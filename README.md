# cloudflare-docker-proxy-with-login

基于 Cloudflare Worker（ES Modules）实现的前后端鉴权彻底解耦的私有 Docker 多仓库代理。**只需绑定 1 个域名、执行 1 次 `docker login`**，即可拉取 Docker Hub、GHCR、GCR、Quay、K8s 全部镜像。

## 核心特性

- **单域名一次登录，全平台拉取**（路径前缀路由，默认直通 Docker Hub，同时兼容完整上游域名与短前缀）：

  | 上游仓库 | 短前缀写法（推荐） | 完整域名写法（直接加前缀即可） |
  | --- | --- | --- |
  | Docker Hub 官方镜像 | `<domain>/nginx:alpine` | `<domain>/docker.io/nginx:alpine` |
  | Docker Hub 常规镜像 | `<domain>/bitnami/redis:latest` | `<domain>/docker.io/bitnami/redis:latest` |
  | GHCR (`ghcr.io`) | `<domain>/ghcr/<owner>/<repo>:<tag>` | `<domain>/ghcr.io/<owner>/<repo>:<tag>` |
  | GCR (`gcr.io`) | `<domain>/gcr/<project>/<repo>:<tag>` | `<domain>/gcr.io/<project>/<repo>:<tag>` |
  | Quay (`quay.io`) | `<domain>/quay/<org>/<repo>:<tag>` | `<domain>/quay.io/<org>/<repo>:<tag>` |
  | K8s (`registry.k8s.io`) | `<domain>/k8s/<image>:<tag>` | `<domain>/registry.k8s.io/<image>:<tag>` |

  > 注：如果仍配置了根域名 `CUSTOM_DOMAIN=example.com` 并绑定了 `ghcr/gcr/quay/k8s.example.com`，代码亦向下兼容多子域名模式。

- **Worker 独立 Basic Auth 鉴权**：使用 `SHA-256 + crypto.subtle.timingSafeEqual` 常量时间比对 `AUTH_USER` / `AUTH_PASS`，校验通过后立即剥离客户端 `Authorization` 头，绝不透传给任何上游。
- **后台自动换取上游 Bearer Token**：拦截上游 `401 WWW-Authenticate: Bearer ...`，在 Worker 内部向认证服务器换取 Token 并利用 `caches.default` 缓存（默认 5 分钟）；若配置了 `DOCKER_USER` 和 `DOCKER_PAT`，仅在向 `auth.docker.io` 请求 Token 时附带 Basic Auth，其余上游保持匿名。
- **Blob 301/302/307/308 内部重定向跟随**：使用 `redirect: "manual"` 手动跟随跳转（如 S3/R2/Azure/GCS 预签名链接及 `registry.k8s.io` 区域跳转），跟随重定向时不携带任何 `Authorization` 头并流式返回响应体。

## Cloudflare Dashboard 导入部署步骤

1. 在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Import a repository**，选择本仓库并部署（构建命令可留空，部署命令使用默认的 `npx wrangler deploy`）。
2. 进入部署后的 Worker → **Settings** → **Variables and Secrets**，添加以下变量：

   | 名称 | 类型 | 必填 | 说明 |
   | --- | --- | --- | --- |
   | `AUTH_USER` | Secret | 是 | 客户端 `docker login` 使用的自有账号 |
   | `AUTH_PASS` | Secret | 是 | 客户端 `docker login` 使用的自有密码 |
   | `CUSTOM_DOMAIN` | Text | 否 | 限制允许访问的域名（如 `hub.example.com`）；不填则任意已绑定域名均可使用 |
   | `TOKEN_CACHE_TTL` | Text | 否 | 上游 Token 缓存秒数，默认 `300`（5 分钟） |
   | `DOCKER_USER` | Secret | 否 | Docker Hub 用户名（仅用于 `auth.docker.io` 提额） |
   | `DOCKER_PAT` | Secret | 否 | Docker Hub Personal Access Token（仅用于 `auth.docker.io`） |

3. 进入 **Settings** → **Domains & Routes** → **Add** → **Custom Domain**，**只需绑定 1 个自定义域名**（例如 `hub.example.com`）。
4. （可选）绑定完成后，可在 **Domains & Routes** 中关闭默认的 `*.workers.dev` 入口。

## 使用与测试（只需登录一次）

```bash
# 1. 验证未认证请求会被 401 拦截
curl -i https://hub.example.com/v2/

# 2. 只需登录一次！
docker login hub.example.com -u <AUTH_USER>

# 3. 拉取全部 5 大仓库镜像
# Docker Hub 官方镜像（自动补全 library/）
docker pull hub.example.com/nginx:alpine
# Docker Hub 常规镜像
docker pull hub.example.com/bitnami/redis:latest
# Docker Hub 显式前缀（也支持 docker.io/）
docker pull hub.example.com/docker.io/nginx:alpine

# GHCR（短前缀或完整域名均可）
docker pull hub.example.com/ghcr/linuxserver/nginx:latest
docker pull hub.example.com/ghcr.io/linuxserver/nginx:latest

# GCR
docker pull hub.example.com/gcr/google-containers/pause:3.2
docker pull hub.example.com/gcr.io/google-containers/pause:3.2

# Quay
docker pull hub.example.com/quay/prometheus/node-exporter:latest
docker pull hub.example.com/quay.io/prometheus/node-exporter:latest

# K8s
docker pull hub.example.com/k8s/pause:3.9
docker pull hub.example.com/registry.k8s.io/pause:3.9
```
