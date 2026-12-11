# cloudflare-docker-proxy-with-login

基于 Cloudflare Worker（ES Modules）实现的前后端鉴权彻底解耦的私有 Docker 多仓库代理。

## 核心特性

- **多仓库子域名映射**（通过 `CUSTOM_DOMAIN` 配置根域名）：
  - `docker.<domain>` → `https://registry-1.docker.io`（自动补全官方镜像缺少的 `library/` 前缀）
  - `ghcr.<domain>` → `https://ghcr.io`
  - `gcr.<domain>` → `https://gcr.io`
  - `quay.<domain>` → `https://quay.io`
  - `k8s.<domain>` → `https://registry.k8s.io`
- **Worker 独立 Basic Auth 鉴权**：使用 `SHA-256 + crypto.subtle.timingSafeEqual` 常量时间比对 `AUTH_USER` / `AUTH_PASS`，校验通过后立即剥离客户端 `Authorization` 头，绝不透传给任何上游。
- **后台自动换取上游 Bearer Token**：拦截上游 `401 WWW-Authenticate: Bearer ...`，在 Worker 内部向认证服务器换取 Token 并利用 `caches.default` 缓存（默认 5 分钟）；若配置了 `DOCKER_USER` 和 `DOCKER_PAT`，仅在向 `auth.docker.io` 请求 Token 时附带 Basic Auth，其余上游保持匿名。
- **Blob 301/302/307/308 内部重定向跟随**：使用 `redirect: "manual"` 手动跟随跳转（如 S3/R2/Azure/GCS 预签名链接及 `registry.k8s.io` 区域跳转），跟随重定向时不携带任何 `Authorization` 头并流式返回响应体。

## Cloudflare Dashboard 导入部署步骤

1. 在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Import a repository**，选择本仓库并部署（构建命令可留空，部署命令使用默认的 `npx wrangler deploy`）。
2. 进入部署后的 Worker → **Settings** → **Variables and Secrets**，添加以下变量：

   | 名称 | 类型 | 必填 | 说明 |
   | --- | --- | --- | --- |
   | `CUSTOM_DOMAIN` | Text | 是 | 你的根域名（不含子域名前缀，例如 `example.com`） |
   | `AUTH_USER` | Secret | 是 | 客户端 `docker login` 使用的自有账号 |
   | `AUTH_PASS` | Secret | 是 | 客户端 `docker login` 使用的自有密码 |
   | `TOKEN_CACHE_TTL` | Text | 否 | 上游 Token 缓存秒数，默认 `300`（5 分钟） |
   | `DOCKER_USER` | Secret | 否 | Docker Hub 用户名（仅用于 `auth.docker.io` 提额） |
   | `DOCKER_PAT` | Secret | 否 | Docker Hub Personal Access Token（仅用于 `auth.docker.io`） |

3. 进入 **Settings** → **Domains & Routes** → **Add** → **Custom Domain**，按需绑定子域名：
   - `docker.<domain>`
   - `ghcr.<domain>`
   - `gcr.<domain>`
   - `quay.<domain>`
   - `k8s.<domain>`
4. （可选）绑定完成后，可在 **Domains & Routes** 中关闭默认的 `*.workers.dev` 入口。

## 使用与测试

```bash
# 1. 验证未认证请求会被 401 拦截
curl -i https://docker.example.com/v2/

# 2. 登录对应子域名
docker login docker.example.com -u <AUTH_USER>
docker login ghcr.example.com   -u <AUTH_USER>

# 3. 拉取镜像
docker pull docker.example.com/nginx:alpine
docker pull docker.example.com/bitnami/redis:latest
docker pull ghcr.example.com/linuxserver/nginx:latest
docker pull gcr.example.com/google-containers/pause:3.2
docker pull quay.example.com/prometheus/node-exporter:latest
docker pull k8s.example.com/pause:3.9
```
