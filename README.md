# cloudflare-docker-proxy-with-login

基于 Cloudflare Worker（ES Modules）实现的前后端鉴权彻底解耦的私有 Docker 多仓库代理。**只需绑定 1 个域名（如 `reg.example.com`）、执行 1 次 `docker login`**，即可拉取 Docker Hub、GHCR、GCR、Quay、K8s 全部镜像。

## 核心特性

- **单域名一次登录，全平台拉取**（默认直通 Docker Hub，其余仓库通过路径前缀区分，同时支持完整上游域名）：

  | 上游仓库 | 推荐写法 | 完整上游域名写法 |
  | --- | --- | --- |
  | Docker Hub 官方镜像 | `reg.example.com/nginx:alpine` | `reg.example.com/docker.io/nginx:alpine` |
  | Docker Hub 常规镜像 | `reg.example.com/bitnami/redis:latest` | `reg.example.com/docker.io/bitnami/redis:latest` |
  | GHCR (`ghcr.io`) | `reg.example.com/ghcr/<owner>/<repo>:<tag>` | `reg.example.com/ghcr.io/<owner>/<repo>:<tag>` |
  | GCR (`gcr.io`) | `reg.example.com/gcr/<project>/<repo>:<tag>` | `reg.example.com/gcr.io/<project>/<repo>:<tag>` |
  | Quay (`quay.io`) | `reg.example.com/quay/<org>/<repo>:<tag>` | `reg.example.com/quay.io/<org>/<repo>:<tag>` |
  | K8s (`registry.k8s.io`) | `reg.example.com/k8s/<image>:<tag>` | `reg.example.com/registry.k8s.io/<image>:<tag>` |

  > 注：如果仍配置了根域名 `CUSTOM_DOMAIN=example.com` 并绑定了 `ghcr/gcr/quay/k8s.example.com`，代码亦向下兼容多子域名模式。

- **内置公开 Web UI（零构建）**：直接浏览器访问代理域名首页（`/`）即可打开清爽的 Web 界面，包含「首页（快速开始 + 镜像命令转换器）」、「Docker / K8s 全局配置（含 containerd `hosts.toml` 透明加速一键脚本与本地 Base64 生成）」、「上游仓库支持情况」三个标签页；所有 `/v2/*` 镜像拉取接口仍严格保持 Basic Auth 鉴权。
- **Worker 独立 Basic Auth 鉴权**：使用 `SHA-256 + crypto.subtle.timingSafeEqual` 常量时间比对 `AUTH_USER` / `AUTH_PASS`，校验通过后立即剥离客户端 `Authorization` 头，绝不透传给任何上游。
- **后台自动换取上游 Bearer Token**：拦截上游 `401 WWW-Authenticate: Bearer ...`，在 Worker 内部向认证服务器换取 Token 并利用 `caches.default` 缓存（默认 5 分钟）；若配置了 `DOCKER_USER` 和 `DOCKER_PAT`，仅在向 `auth.docker.io` 请求 Token 时附带 Basic Auth，其余上游保持匿名。
- **Blob 301/302/307/308 内部重定向跟随**：使用 `redirect: "manual"` 手动跟随跳转（如 S3/R2/Azure/GCS 预签名链接及 `registry.k8s.io` 区域跳转），跟随重定向时不携带任何 `Authorization` 头并流式返回响应体。

## Web UI 预览

浏览器直接访问代理域名即可使用内置 Web UI（仅 `/v2/*` 拉取接口需要 Basic Auth 鉴权）：

### 首页（快速开始 + 镜像命令转换器）

![Web UI 首页](docs/images/ui-home.png)

### Docker / Kubernetes 全局配置

![Docker / K8s 全局配置](docs/images/ui-config.png)

### 上游仓库支持情况

![上游仓库支持情况](docs/images/ui-registries.png)

## Cloudflare Dashboard 导入部署步骤

1. 在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Import a repository**，选择本仓库并部署（构建命令可留空，部署命令使用默认的 `npx wrangler deploy`）。
2. 进入部署后的 Worker → **Settings** → **Variables and Secrets**，添加以下变量：

   | 名称 | 类型 | 必填 | 说明 |
   | --- | --- | --- | --- |
   | `AUTH_USER` | Secret | 是 | 客户端 `docker login` 使用的自有账号 |
   | `AUTH_PASS` | Secret | 是 | 客户端 `docker login` 使用的自有密码 |
   | `CUSTOM_DOMAIN` | Text | 否 | 限制允许访问的域名（如 `reg.example.com`）；不填则任意已绑定域名均可使用 |
   | `TOKEN_CACHE_TTL` | Text | 否 | 上游 Token 缓存秒数，默认 `300`（5 分钟） |
   | `DOCKER_USER` | Secret | 否 | Docker Hub 用户名（仅用于 `auth.docker.io` 提额） |
   | `DOCKER_PAT` | Secret | 否 | Docker Hub Personal Access Token（仅用于 `auth.docker.io`） |

3. 进入 **Settings** → **Domains & Routes** → **Add** → **Custom Domain**，**只需绑定 1 个自定义域名**（例如 `reg.example.com`）。
4. （可选）绑定完成后，可在 **Domains & Routes** 中关闭默认的 `*.workers.dev` 入口。

## 使用与测试（只需登录一次）

```bash
# 1. 验证未认证请求会被 401 拦截
curl -i https://reg.example.com/v2/

# 2. 只需登录一次！
docker login reg.example.com -u <AUTH_USER>

# 3. 拉取全部 5 大仓库镜像
# Docker Hub（默认，无需前缀；官方镜像自动补全 library/）
docker pull reg.example.com/nginx:alpine
docker pull reg.example.com/bitnami/redis:latest
docker pull reg.example.com/docker/dockerfile:1

# GHCR
docker pull reg.example.com/ghcr/linuxserver/nginx:latest

# GCR
docker pull reg.example.com/gcr/google-containers/pause:3.2

# Quay
docker pull reg.example.com/quay/prometheus/node-exporter:latest

# K8s
docker pull reg.example.com/k8s/pause:3.9
```
