/**
 * Cloudflare Worker - 前后端鉴权彻底解耦的私有 Docker 多仓库代理（单域名一次登录版）
 *
 * 核心特性：
 * 1. 单域名一次登录拉取全平台镜像（路径前缀路由，默认走 Docker Hub，同时兼容传统多子域名路由）：
 *    只需 `docker login reg.example.com` 一次，即可拉取全部 5 大仓库：
 *    - Docker Hub（默认）：reg.example.com/nginx:alpine        -> https://registry-1.docker.io/v2/library/nginx/...
 *                         reg.example.com/bitnami/redis:7     -> https://registry-1.docker.io/v2/bitnami/redis/...
 *                         reg.example.com/docker/dockerfile:1 -> https://registry-1.docker.io/v2/docker/dockerfile/...
 *    - GHCR：             reg.example.com/ghcr/<owner>/<repo> （也支持 ghcr.io/）
 *    - GCR：              reg.example.com/gcr/<project>/<repo>（也支持 gcr.io/）
 *    - Quay：             reg.example.com/quay/<org>/<repo>   （也支持 quay.io/）
 *    - K8s：              reg.example.com/k8s/<image>         （也支持 registry.k8s.io/）
 *    （若同时配置了 CUSTOM_DOMAIN 为根域名并绑定 ghcr/gcr/quay/k8s.<domain>，仍自动兼容）
 * 2. Worker 独立 Basic Auth 鉴权（SHA-256 + timingSafeEqual 常量时间比对），
 *    鉴权通过后立即删除客户端 Authorization 请求头，绝不透传给上游。
 * 3. Worker 后台自动换取上游 Bearer Token（不透传上游 401 WWW-Authenticate），
 *    并使用 caches.default 对 Token 做短期缓存（默认 5 分钟）；
 *    若配置了 DOCKER_USER 与 DOCKER_PAT，仅在请求 auth.docker.io 时附带 Basic Auth。
 * 4. 手动跟随上游 301/302/307/308 重定向（如 S3/R2/Azure/GCS 预签名下载链接），
 *    跟随重定向时绝不携带任何 Authorization 头，并流式返回响应体。
 */

import { renderWebUIResponse } from "./ui.js";

/** 默认上游（无路径前缀时默认代理到 Docker Hub） */
const DEFAULT_UPSTREAM = Object.freeze({
  upstreamOrigin: "https://registry-1.docker.io",
  isDockerHub: true,
});

/** 单域名路径前缀到上游 Registry 的映射表（无前缀默认走 Docker Hub，避免与 docker/* 官方命名空间冲突） */
const PATH_PREFIX_ROUTES = Object.freeze({
  "docker.io": {
    upstreamOrigin: "https://registry-1.docker.io",
    isDockerHub: true,
  },
  "registry-1.docker.io": {
    upstreamOrigin: "https://registry-1.docker.io",
    isDockerHub: true,
  },
  ghcr: {
    upstreamOrigin: "https://ghcr.io",
    isDockerHub: false,
  },
  "ghcr.io": {
    upstreamOrigin: "https://ghcr.io",
    isDockerHub: false,
  },
  gcr: {
    upstreamOrigin: "https://gcr.io",
    isDockerHub: false,
  },
  "gcr.io": {
    upstreamOrigin: "https://gcr.io",
    isDockerHub: false,
  },
  quay: {
    upstreamOrigin: "https://quay.io",
    isDockerHub: false,
  },
  "quay.io": {
    upstreamOrigin: "https://quay.io",
    isDockerHub: false,
  },
  k8s: {
    upstreamOrigin: "https://registry.k8s.io",
    isDockerHub: false,
  },
  "registry.k8s.io": {
    upstreamOrigin: "https://registry.k8s.io",
    isDockerHub: false,
  },
});

/** 兼容多子域名模式下的专属子域名映射（docker.<domain> 走统一模式，既可拉 Docker Hub 也可带前缀拉其他源） */
const DEDICATED_SUBDOMAIN_ROUTES = Object.freeze({
  ghcr: { upstreamOrigin: "https://ghcr.io", isDockerHub: false },
  gcr: { upstreamOrigin: "https://gcr.io", isDockerHub: false },
  quay: { upstreamOrigin: "https://quay.io", isDockerHub: false },
  k8s: { upstreamOrigin: "https://registry.k8s.io", isDockerHub: false },
});

/** 默认 Token 缓存时长（秒）：5 分钟 */
const DEFAULT_TOKEN_CACHE_TTL = 300;

/** 提前刷新缓冲时长（秒），避免缓存即将过期的 Token */
const TOKEN_EXPIRY_BUFFER_SECONDS = 30;

/** 最大允许跟随的重定向跳数，防止死循环 */
const MAX_REDIRECTS = 5;

/** 标识支持重定向的状态码 */
const REDIRECT_STATUSES = new Set([301, 302, 307, 308]);

/** HTTP 规范中不允许携带响应体的状态码 */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/** 仅允许在转发到上游时保留的客户端请求头（显式排除 Authorization / Cookie / CF-* 等） */
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "content-type",
  "if-match",
  "if-modified-since",
  "if-none-match",
  "if-unmodified-since",
  "range",
  "user-agent",
];

export default {
  /**
   * Cloudflare Worker ES Modules 入口
   * @param {Request} request
   * @param {Record<string, string | undefined>} env
   * @param {ExecutionContext} ctx
   * @returns {Promise<Response>}
   */
  async fetch(request, env, ctx) {
    // 1. 基础配置检查（Fail-Closed：未配置账号密码时拒绝服务，防止裸奔）
    if (!env.AUTH_USER || !env.AUTH_PASS) {
      return jsonError(
        500,
        "INTERNAL_ERROR",
        "Worker misconfigured: AUTH_USER and AUTH_PASS secrets must be set."
      );
    }

    // 2. 校验域名并解析路由模式（支持单域名统一登录模式 + 兼容传统多子域名模式）
    const incomingUrl = new URL(request.url);
    const customDomain = normalizeDomain(env.CUSTOM_DOMAIN);
    const hostMode = resolveHostMode(incomingUrl.hostname, customDomain);

    // 3. 公开主页 Web UI（仅 GET/HEAD /、/index.html 与 /favicon.ico 免鉴权，所有 /v2/* 及其他路径严格执行 Basic Auth）
    if (
      (incomingUrl.pathname === "/" ||
        incomingUrl.pathname === "/index.html" ||
        incomingUrl.pathname === "/favicon.ico") &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      if (!hostMode) {
        return jsonError(
          404,
          "NAME_UNKNOWN",
          `Unknown registry host: ${incomingUrl.hostname}`
        );
      }
      if (incomingUrl.pathname === "/favicon.ico") {
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "public, max-age=86400" },
        });
      }
      return renderWebUIResponse({
        host: incomingUrl.host,
        hostMode,
        method: request.method,
      });
    }

    // 4. 拦截所有非公开主页请求（含 /v2/*），执行独立的 Basic Auth 校验
    const isAuthenticated = await verifyClientBasicAuth(
      request.headers.get("Authorization"),
      env.AUTH_USER,
      env.AUTH_PASS
    );

    if (!isAuthenticated) {
      return unauthorizedClientResponse();
    }

    if (!hostMode) {
      return jsonError(
        404,
        "NAME_UNKNOWN",
        `Unknown registry host: ${incomingUrl.hostname}`
      );
    }

    // 5. 鉴权通过后，立即剥离客户端的 Authorization 请求头（构建干净的上游请求头）
    //    确保自有凭据绝对不会透传给任何上游仓库或重定向目标
    const sanitizedHeaders = buildSanitizedUpstreamHeaders(request.headers);

    // 5. 处理 Docker Registry v2 根路径探测（docker login / pull 初始化检查）
    //    客户端已通过 Worker Basic Auth 校验，直接返回 200 OK，
    //    使单次 `docker login <domain>` 即可畅通所有上游仓库。
    if (
      (incomingUrl.pathname === "/v2" || incomingUrl.pathname === "/v2/") &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      return new Response(request.method === "HEAD" ? null : "{}", {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Docker-Distribution-Api-Version": "registry/2.0",
        },
      });
    }

    // 6. 解析目标上游仓库与重写后的上游路径
    const { upstreamOrigin, upstreamPath } = resolveUpstreamTarget(
      hostMode,
      incomingUrl.pathname
    );
    const upstreamUrl = new URL(upstreamPath + incomingUrl.search, upstreamOrigin);

    // 非 GET/HEAD 请求提前缓存 body，避免 401 重试或 307 重定向时触发 Body already used
    const requestBody =
      request.method === "GET" || request.method === "HEAD"
        ? null
        : await request.arrayBuffer();

    // 7. 向上游发起请求：内部自动处理 401 Token 换取与 301/302/307/308 Blob 重定向
    try {
      const upstreamResponse = await fetchUpstreamWithAuthAndRedirects({
        initialUrl: upstreamUrl,
        method: request.method,
        baseHeaders: sanitizedHeaders,
        body: requestBody,
        cacheHostname: incomingUrl.hostname.toLowerCase(),
        env,
        ctx,
      });

      return buildClientResponse(upstreamResponse, request.method);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonError(502, "UNAVAILABLE", `Upstream proxy error: ${message}`);
    }
  },
};

/* ============================================================================
 * 鉴权模块（Worker 独立 Basic Auth，常量时间比对）
 * ========================================================================== */

/**
 * 校验客户端传入的 Authorization: Basic <base64> 请求头
 * @param {string | null} authHeader
 * @param {string} expectedUser
 * @param {string} expectedPass
 * @returns {Promise<boolean>}
 */
async function verifyClientBasicAuth(authHeader, expectedUser, expectedPass) {
  if (!authHeader) {
    return false;
  }

  // RFC 7617: Basic 方案名大小写不敏感
  const match = authHeader.match(/^Basic\s+([A-Za-z0-9+/=]+)\s*$/i);
  if (!match) {
    return false;
  }

  let decoded;
  try {
    decoded = decodeBase64Utf8(match[1]);
  } catch {
    return false;
  }

  // 仅按第一个冒号拆分，允许密码本身包含冒号
  const colonIndex = decoded.indexOf(":");
  if (colonIndex === -1) {
    return false;
  }

  const providedUser = decoded.slice(0, colonIndex);
  const providedPass = decoded.slice(colonIndex + 1);

  // 同时比对用户名与密码（不短路），避免通过耗时推测哪个字段错误
  const [userOk, passOk] = await Promise.all([
    timingSafeEqualString(providedUser, expectedUser),
    timingSafeEqualString(providedPass, expectedPass),
  ]);

  return userOk && passOk;
}

/**
 * 常量时间字符串比对：
 * 先对双方做 SHA-256 摘要统一为 32 字节定长缓冲，再使用 crypto.subtle.timingSafeEqual 比对，
 * 避免因明文长度不同导致的提前返回或长度侧信道泄露。
 * @param {string} a
 * @param {string} b
 * @returns {Promise<boolean>}
 */
async function timingSafeEqualString(a, b) {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);

  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(hashA, hashB);
  }

  // 兜底实现（适用于本地非 Workers 运行时单测）
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

/**
 * 返回符合 Docker Registry v2 规范的 401 Basic Auth 质询响应
 * @returns {Response}
 */
function unauthorizedClientResponse() {
  return new Response(
    JSON.stringify({
      errors: [
        {
          code: "UNAUTHORIZED",
          message: "authentication required",
        },
      ],
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "WWW-Authenticate": 'Basic realm="Private Docker Proxy"',
        "Docker-Distribution-Api-Version": "registry/2.0",
      },
    }
  );
}

/* ============================================================================
 * 路由与路径重写模块（支持单域名路径前缀 + 兼容多子域名）
 * ========================================================================== */

/**
 * 标准化域名（去除协议头、空白与首尾点号，转小写）
 * @param {string | undefined} domain
 * @returns {string}
 */
function normalizeDomain(domain) {
  if (!domain) return "";
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^\.+|\.+$/g, "");
}

/**
 * 解析当前请求 Host 的工作模式：
 * - 未设置 CUSTOM_DOMAIN：所有绑定到本 Worker 的域名均以单域名统一模式（unified）工作
 * - 设置 CUSTOM_DOMAIN 为单域名（如 hub.example.com）：精确匹配该域名，以 unified 模式工作
 * - 设置 CUSTOM_DOMAIN 为根域名（如 example.com）：
 *     - docker.<domain> 以 unified 模式工作（默认 Docker Hub，且支持 /ghcr/、/k8s/ 等前缀）
 *     - ghcr/gcr/quay/k8s.<domain> 以 dedicated 模式直连对应上游（向下兼容）
 * @param {string} hostname
 * @param {string} customDomain
 * @returns {{ mode: "unified" } | { mode: "dedicated", target: { upstreamOrigin: string, isDockerHub: boolean } } | null}
 */
function resolveHostMode(hostname, customDomain) {
  const lowerHost = hostname.toLowerCase();

  // 未限制 CUSTOM_DOMAIN 时，任意已绑定域名直接进入单域名统一模式
  if (!customDomain) {
    return { mode: "unified" };
  }

  // 精确匹配自定义单域名（例如 CUSTOM_DOMAIN = "hub.example.com" 或 "docker.example.com"）
  if (lowerHost === customDomain) {
    return { mode: "unified" };
  }

  // 兼容根域名下的子域名绑定（例如 CUSTOM_DOMAIN = "example.com"）
  const suffix = `.${customDomain}`;
  if (lowerHost.endsWith(suffix)) {
    const prefix = lowerHost.slice(0, -suffix.length);
    if (prefix === "docker") {
      return { mode: "unified" };
    }
    const dedicated = DEDICATED_SUBDOMAIN_ROUTES[prefix];
    if (dedicated) {
      return { mode: "dedicated", target: dedicated };
    }
  }

  return null;
}

/**
 * 根据工作模式与请求路径解析最终上游 Origin 与路径：
 * - unified（单域名一次登录模式）：
 *     /v2/ghcr/owner/repo/manifests/tag      -> https://ghcr.io/v2/owner/repo/manifests/tag
 *     /v2/ghcr.io/owner/repo/manifests/tag   -> https://ghcr.io/v2/owner/repo/manifests/tag
 *     /v2/gcr/proj/img/manifests/tag         -> https://gcr.io/v2/proj/img/manifests/tag
 *     /v2/quay/org/repo/manifests/tag        -> https://quay.io/v2/org/repo/manifests/tag
 *     /v2/k8s/pause/manifests/3.9            -> https://registry.k8s.io/v2/pause/manifests/3.9
 *     /v2/registry.k8s.io/pause/manifests/3.9 -> https://registry.k8s.io/v2/pause/manifests/3.9
 *     /v2/docker.io/nginx/manifests/latest   -> https://registry-1.docker.io/v2/library/nginx/manifests/latest
 *     /v2/nginx/manifests/latest             -> https://registry-1.docker.io/v2/library/nginx/manifests/latest
 *     /v2/bitnami/redis/manifests/latest     -> https://registry-1.docker.io/v2/bitnami/redis/manifests/latest
 *     /v2/docker/dockerfile/manifests/1      -> https://registry-1.docker.io/v2/docker/dockerfile/manifests/1
 * - dedicated（兼容多子域名模式）：直连对应子域名上游
 *
 * @param {{ mode: "unified" } | { mode: "dedicated", target: { upstreamOrigin: string, isDockerHub: boolean } }} hostMode
 * @param {string} pathname
 * @returns {{ upstreamOrigin: string, upstreamPath: string }}
 */
function resolveUpstreamTarget(hostMode, pathname) {
  if (hostMode.mode === "dedicated") {
    return {
      upstreamOrigin: hostMode.target.upstreamOrigin,
      upstreamPath: hostMode.target.isDockerHub
        ? rewriteDockerHubPath(pathname)
        : pathname,
    };
  }

  // 单域名模式：检查是否包含上游路径前缀（要求前缀之后至少还有一段镜像名）
  const prefixMatch = pathname.match(
    /^\/v2\/([^/]+)\/(.+?)\/(manifests|blobs|tags|referrers)(\/.*)?$/
  );

  if (prefixMatch) {
    const candidatePrefix = prefixMatch[1].toLowerCase();
    const prefixRoute = PATH_PREFIX_ROUTES[candidatePrefix];
    if (prefixRoute) {
      const strippedPath = `/v2/${prefixMatch[2]}/${prefixMatch[3]}${
        prefixMatch[4] || ""
      }`;
      return {
        upstreamOrigin: prefixRoute.upstreamOrigin,
        upstreamPath: prefixRoute.isDockerHub
          ? rewriteDockerHubPath(strippedPath)
          : strippedPath,
      };
    }
  }

  // 无匹配路径前缀时，默认路由至 Docker Hub（并自动补全单段官方镜像的 library/ 前缀）
  return {
    upstreamOrigin: DEFAULT_UPSTREAM.upstreamOrigin,
    upstreamPath: rewriteDockerHubPath(pathname),
  };
}

/**
 * 针对 Docker Hub 自动补全官方镜像缺少的 library/ 前缀
 * 示例：
 *   /v2/nginx/manifests/latest      -> /v2/library/nginx/manifests/latest
 *   /v2/nginx/blobs/sha256:...      -> /v2/library/nginx/blobs/sha256:...
 *   /v2/nginx/tags/list             -> /v2/library/nginx/tags/list
 *   /v2/library/nginx/manifests/... -> 保持不变
 *   /v2/bitnami/redis/manifests/... -> 保持不变
 *   /v2/_catalog                    -> 保持不变
 * @param {string} pathname
 * @returns {string}
 */
function rewriteDockerHubPath(pathname) {
  const match = pathname.match(
    /^\/v2\/([^/]+)\/(manifests|blobs|tags|referrers)(\/.*)?$/
  );
  if (match && !match[1].startsWith("_")) {
    return `/v2/library/${match[1]}/${match[2]}${match[3] || ""}`;
  }
  return pathname;
}

/**
 * 构建发往上游的干净请求头：
 * 显式删除客户端 Authorization 头，仅保留拉取镜像所需的白名单请求头。
 * @param {Headers} clientHeaders
 * @returns {Headers}
 */
function buildSanitizedUpstreamHeaders(clientHeaders) {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = clientHeaders.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  // 显式确保绝不携带客户端 Authorization / Cookie
  headers.delete("Authorization");
  headers.delete("Cookie");

  if (!headers.has("user-agent")) {
    headers.set("user-agent", "cloudflare-docker-proxy/1.0");
  }
  return headers;
}

/* ============================================================================
 * 上游请求、后台 Bearer Token 换取、缓存与重定向跟随模块
 * ========================================================================== */

/**
 * 向上游发起请求，内部自动处理：
 * - 上游返回 401 时解析 WWW-Authenticate 并后台换取 Bearer Token（带缓存）后重试
 * - 上游返回 301/302/307/308 时手动跟随重定向，并在跟随重定向时剥离所有 Authorization 头
 */
async function fetchUpstreamWithAuthAndRedirects({
  initialUrl,
  method,
  baseHeaders,
  body,
  cacheHostname,
  env,
  ctx,
}) {
  let currentUrl = initialUrl;
  let currentMethod = method;
  let currentBody = body;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // 每一跳都从干净的无 Authorization 请求头出发，确保重定向目标（如 S3/R2）不会收到任何鉴权头
    const hopHeaders = new Headers(baseHeaders);
    hopHeaders.delete("Authorization");

    let response = await fetch(currentUrl.toString(), {
      method: currentMethod,
      headers: hopHeaders,
      body: currentBody,
      redirect: "manual",
    });

    // 若上游返回 401 且包含 Bearer 质询，由 Worker 后台自动换取上游 Token 并重试
    if (response.status === 401) {
      const wwwAuth = response.headers.get("WWW-Authenticate");
      const challenge = parseBearerChallenge(wwwAuth);

      if (challenge) {
        // 释放 401 响应体连接，避免占用 Workers 并发连接槽
        await cancelBodySafely(response);

        response = await retryWithUpstreamToken({
          targetUrl: currentUrl,
          method: currentMethod,
          baseHeaders: hopHeaders,
          body: currentBody,
          challenge,
          cacheHostname,
          env,
          ctx,
        });
      }
    }

    // 处理 301/302/307/308 重定向（典型场景：Blob 层跳转至 S3 / R2 / Azure / GCS 预签名 URL，
    // 或 registry.k8s.io 跳转至就近的 *.pkg.dev）
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("Location");
      if (!location) {
        return response;
      }

      if (hop === MAX_REDIRECTS) {
        await cancelBodySafely(response);
        throw new Error(`Exceeded maximum redirects (${MAX_REDIRECTS})`);
      }

      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.protocol !== "https:" && nextUrl.protocol !== "http:") {
        await cancelBodySafely(response);
        throw new Error(`Unsupported redirect protocol: ${nextUrl.protocol}`);
      }

      // 释放 3xx 响应体，准备发起下一跳请求
      await cancelBodySafely(response);

      // 按 HTTP 规范：301/302 对非 GET/HEAD 请求转为 GET；307/308 保持原方法
      if (
        (response.status === 301 || response.status === 302) &&
        currentMethod !== "GET" &&
        currentMethod !== "HEAD"
      ) {
        currentMethod = "GET";
        currentBody = null;
      }

      currentUrl = nextUrl;
      continue;
    }

    // 最终响应（200/206/304/404 等）直接流式返回
    return response;
  }

  throw new Error(`Exceeded maximum redirects (${MAX_REDIRECTS})`);
}

/**
 * 获取上游 Bearer Token 并重试请求；
 * 如果命中缓存的 Token 被上游拒绝（提前失效），自动强制刷新一次 Token 再重试。
 */
async function retryWithUpstreamToken({
  targetUrl,
  method,
  baseHeaders,
  body,
  challenge,
  cacheHostname,
  env,
  ctx,
}) {
  const tokenResult = await getUpstreamBearerToken({
    challenge,
    cacheHostname,
    env,
    ctx,
    forceRefresh: false,
  });

  if (!tokenResult) {
    return jsonError(
      502,
      "UNAVAILABLE",
      "Failed to obtain Bearer token from upstream auth server."
    );
  }

  const retryHeaders = new Headers(baseHeaders);
  retryHeaders.set("Authorization", `Bearer ${tokenResult.token}`);

  let response = await fetch(targetUrl.toString(), {
    method,
    headers: retryHeaders,
    body,
    redirect: "manual",
  });

  // 如果用的是缓存中的旧 Token 且上游仍返回 401，强制向认证服务器刷新一次 Token 重试
  if (response.status === 401 && tokenResult.fromCache) {
    await cancelBodySafely(response);

    const freshToken = await getUpstreamBearerToken({
      challenge,
      cacheHostname,
      env,
      ctx,
      forceRefresh: true,
    });

    if (freshToken) {
      const freshHeaders = new Headers(baseHeaders);
      freshHeaders.set("Authorization", `Bearer ${freshToken.token}`);
      response = await fetch(targetUrl.toString(), {
        method,
        headers: freshHeaders,
        body,
        redirect: "manual",
      });
    }
  }

  return response;
}

/**
 * 解析上游返回的 WWW-Authenticate: Bearer ... 响应头
 * 提取 realm、service、scope
 * @param {string | null} header
 * @returns {{ realm: string, service: string, scope: string } | null}
 */
function parseBearerChallenge(header) {
  if (!header || !/^bearer\s+/i.test(header)) {
    return null;
  }

  const paramString = header.replace(/^bearer\s+/i, "");
  const params = {};
  // 支持带双引号（含转义）与不带双引号的键值对
  const regex = /([a-zA-Z0-9_-]+)=(?:"((?:[^"\\]|\\.)*)"|([^,\s]+))/g;
  let match;

  while ((match = regex.exec(paramString)) !== null) {
    const key = match[1].toLowerCase();
    const value =
      match[2] !== undefined ? match[2].replace(/\\(.)/g, "$1") : match[3];
    if (key === "scope" && params.scope) {
      params.scope = `${params.scope} ${value}`;
    } else {
      params[key] = value;
    }
  }

  if (!params.realm) {
    return null;
  }

  try {
    const realmUrl = new URL(params.realm);
    if (realmUrl.protocol !== "https:") {
      return null;
    }
  } catch {
    return null;
  }

  return {
    realm: params.realm,
    service: params.service || "",
    scope: params.scope || "",
  };
}

/**
 * 获取上游 Bearer Token（优先读取 Cloudflare caches.default 短期缓存）
 *
 * 缓存 Key 基于 realm + service + scope（以及是否使用 DOCKER_USER 凭据区分）。
 * 若环境变量存在 DOCKER_USER 与 DOCKER_PAT，仅在向 auth.docker.io 请求 Token 时附带 Basic Auth，
 * 其余上游仓库始终保持匿名请求。
 *
 * @returns {Promise<{ token: string, fromCache: boolean } | null>}
 */
async function getUpstreamBearerToken({
  challenge,
  cacheHostname,
  env,
  ctx,
  forceRefresh,
}) {
  const tokenUrl = new URL(challenge.realm);
  if (challenge.service) {
    tokenUrl.searchParams.set("service", challenge.service);
  }
  if (challenge.scope) {
    tokenUrl.searchParams.set("scope", challenge.scope);
  }

  // 判断是否为 Docker Hub 认证服务器且配置了上游凭据
  const isDockerAuthHost =
    tokenUrl.protocol === "https:" &&
    tokenUrl.hostname.toLowerCase() === "auth.docker.io";
  const useDockerPat = Boolean(
    isDockerAuthHost && env.DOCKER_USER && env.DOCKER_PAT
  );

  // 构造位于当前 Cloudflare Zone 域名下的缓存 Key，确保 caches.default 稳定命中
  const cacheIdentity = [
    challenge.realm,
    challenge.service,
    challenge.scope,
    useDockerPat ? `docker-pat:${env.DOCKER_USER}` : "anonymous",
  ].join("\n");

  const cacheKeyUrl = await buildTokenCacheKeyUrl(cacheHostname, cacheIdentity);
  const cache = typeof caches !== "undefined" ? caches.default : null;

  // 1. 尝试从 caches.default 读取缓存 Token
  if (!forceRefresh && cache) {
    try {
      const cached = await cache.match(cacheKeyUrl);
      if (cached) {
        const data = await cached.json();
        if (data && typeof data.token === "string" && data.token.length > 0) {
          return { token: data.token, fromCache: true };
        }
      }
    } catch {
      // 缓存读取异常时静默降级为回源请求
    }
  }

  // 2. 向目标认证服务器请求新 Token
  const tokenReqHeaders = new Headers({
    Accept: "application/json",
    "User-Agent": "cloudflare-docker-proxy/1.0",
  });

  // 严格限制：仅在向 auth.docker.io 请求 Token 且配置了 DOCKER_USER & DOCKER_PAT 时附带 Basic Auth
  if (useDockerPat) {
    tokenReqHeaders.set(
      "Authorization",
      `Basic ${encodeBase64Utf8(`${env.DOCKER_USER}:${env.DOCKER_PAT}`)}`
    );
  }

  const tokenResp = await fetch(tokenUrl.toString(), {
    method: "GET",
    headers: tokenReqHeaders,
    redirect: "follow",
  });

  if (!tokenResp.ok) {
    await cancelBodySafely(tokenResp);
    return null;
  }

  let tokenData;
  try {
    tokenData = await tokenResp.json();
  } catch {
    return null;
  }

  const token = tokenData.token || tokenData.access_token;
  if (!token || typeof token !== "string") {
    return null;
  }

  // 3. 将新 Token 写入 caches.default（默认 5 分钟；若上游返回 expires_in，则预留 30s 安全缓冲）
  if (cache) {
    const configuredTtl = parsePositiveInt(
      env.TOKEN_CACHE_TTL,
      DEFAULT_TOKEN_CACHE_TTL
    );
    const effectiveTtl =
      typeof tokenData.expires_in === "number" && tokenData.expires_in > 0
        ? Math.min(
            configuredTtl,
            Math.max(
              0,
              Math.floor(tokenData.expires_in) - TOKEN_EXPIRY_BUFFER_SECONDS
            )
          )
        : configuredTtl;

    if (effectiveTtl > 0) {
      const cacheEntry = new Response(JSON.stringify({ token }), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${effectiveTtl}`,
        },
      });

      const putPromise = cache.put(cacheKeyUrl, cacheEntry).catch(() => {});
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }
  }

  return { token, fromCache: false };
}

/* ============================================================================
 * 响应构造与工具函数
 * ========================================================================== */

/**
 * 构造返回给客户端的最终响应：
 * - 严禁透传上游的 WWW-Authenticate（防止 Bearer 质询泄漏给客户端破坏前后端鉴权解耦）
 * - 若换取 Token 重试后上游仍返回 401（例如目标镜像为上游私有仓库或不存在），
 *   转换为 403 Forbidden 返回，避免 Docker 客户端误以为 Worker 自身的 Basic Auth 失败。
 * @param {Response} upstreamResponse
 * @param {string} method
 * @returns {Promise<Response>}
 */
async function buildClientResponse(upstreamResponse, method) {
  // 若换取上游 Token 后上游仍然返回 401，绝不透传上游 401/WWW-Authenticate
  if (upstreamResponse.status === 401) {
    await cancelBodySafely(upstreamResponse);
    return jsonError(
      403,
      "DENIED",
      "Upstream registry denied access (repository may not exist or require upstream credentials)."
    );
  }

  const responseHeaders = new Headers(upstreamResponse.headers);
  // 防御性清理：绝不将上游的 WWW-Authenticate 或 Cookie 透传给客户端
  responseHeaders.delete("WWW-Authenticate");
  responseHeaders.delete("Set-Cookie");

  if (!responseHeaders.has("Docker-Distribution-Api-Version")) {
    responseHeaders.set("Docker-Distribution-Api-Version", "registry/2.0");
  }

  const shouldOmitBody =
    method === "HEAD" || NULL_BODY_STATUSES.has(upstreamResponse.status);
  if (shouldOmitBody) {
    await cancelBodySafely(upstreamResponse);
  }

  return new Response(shouldOmitBody ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

/**
 * 生成符合 OCI / Docker Registry v2 风格的 JSON 错误响应
 * @param {number} status
 * @param {string} code
 * @param {string} message
 * @returns {Response}
 */
function jsonError(status, code, message) {
  return new Response(
    JSON.stringify({
      errors: [{ code, message }],
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Docker-Distribution-Api-Version": "registry/2.0",
      },
    }
  );
}

/**
 * 使用 SHA-256 为 Token 缓存构造定长、合法的 URL Key
 * @param {string} cacheHostname
 * @param {string} identity
 * @returns {Promise<string>}
 */
async function buildTokenCacheKeyUrl(cacheHostname, identity) {
  const hashBuffer = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(identity)
  );
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `https://${cacheHostname}/__worker_token_cache__/${hashHex}`;
}

/**
 * UTF-8 安全的 Base64 编码
 * @param {string} str
 * @returns {string}
 */
function encodeBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * UTF-8 安全的 Base64 解码
 * @param {string} base64
 * @returns {string}
 */
function decodeBase64Utf8(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/**
 * 安全解析正整数配置项
 * @param {string | undefined} raw
 * @param {number} fallback
 * @returns {number}
 */
function parsePositiveInt(raw, fallback) {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * 安全释放不再使用的响应体，防止连接泄漏
 * @param {Response} response
 */
async function cancelBodySafely(response) {
  try {
    if (response.body && !response.bodyUsed) {
      await response.body.cancel();
    }
  } catch {
    // 忽略已关闭流导致的异常
  }
}
