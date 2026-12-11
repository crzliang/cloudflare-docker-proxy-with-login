<div align="center">

# 🐳 Private Docker Registry Proxy

**只需 1 个域名、执行 1 次 `docker login`，私有安全拉取全平台容器镜像**

基于 Cloudflare Workers 零构建部署 · 支持 Docker Hub / GHCR / GCR / Quay / Kubernetes · 内置清爽 Web UI

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflareworkers&logoColor=white)](https://workers.cloudflare.com/)
[![Zero Build](https://img.shields.io/badge/Build-Zero%20Build-0284c7?style=flat-square)](src/index.js)
[![Registries](https://img.shields.io/badge/Upstreams-5%20Registries-10b981?style=flat-square)](#支持的上游仓库)
[![Auth](https://img.shields.io/badge/Auth-Basic%20Auth-6366f1?style=flat-square)](#工作原理与安全设计)

[核心特性](#核心特性) · [界面预览](#界面预览) · [工作原理](#工作原理与安全设计) · [3 分钟部署](#3-分钟快速部署) · [使用示例](#使用与测试)

<br />

<img src="docs/images/ui-home.png" alt="Web UI 首页预览" width="920" />

</div>

---

## 为什么选择本项目？

自建私有 Docker 镜像代理时，传统方案往往需要在「多域名繁琐配置」「无鉴权被刷爆额度」「VPS 运维成本」之间妥协。本项目用单个 Cloudflare Worker 一次性解决这些问题：

| 对比维度 | 传统多子域名代理 | 公开无鉴权代理 | **本项目** |
| --- | --- | --- | --- |
| **域名与登录** | 需绑定 5 个域名、执行 5 次登录 | 无需登录 | **1 个域名、1 次登录、全平台拉取** |
| **安全隔离** | 需逐个配置鉴权策略 | 易被滥用刷爆配额 | **独立 Basic Auth，自有凭据绝不透传上游** |
| **部署与运维** | 需要 VPS + Nginx + 证书续期 | 依赖第三方可用性 | **Cloudflare Workers 零构建、全球边缘加速** |
| **团队上手** | 手动记路径规则、拼命令 | 无引导工具 | **内置公开 Web UI（命令转换 + K8s 一键配置）** |

---

## 核心特性

- **单域名一次登录，覆盖 5 大主流仓库**：默认直通 Docker Hub（自动补全官方镜像 `library/`），GHCR / GCR / Quay / K8s 通过路径前缀统一路由，也支持完整上游域名写法。
- **内置零构建 Web UI**：浏览器打开代理域名即可使用镜像命令转换器（支持 `docker` / `podman` / `nerdctl`、拉取并还原原名命令）、Docker & K8s（containerd `hosts.toml` 透明加速一键脚本）全局配置与上游规则速查；所有 `/v2/*` 拉取接口依然严格鉴权。
- **严谨的安全边界**：客户端 Basic Auth 采用 `SHA-256 + crypto.subtle.timingSafeEqual` 常量时间比对，校验通过后立即剥离 `Authorization` 请求头，绝不透传给任何上游或重定向目标；未配置凭据时默认 Fail-Closed。
- **高性能 Token 缓存与流式传输**：后台自动拦截上游 `401 Bearer` 质询并换取 Token，借助 `caches.default` 缓存（默认 5 分钟）；支持可选配置 `DOCKER_USER` / `DOCKER_PAT` 仅对 `auth.docker.io` 提额；内部手动跟随 Blob 301/302/307/308 预签名重定向并流式返回。

### 支持的上游仓库

| 上游仓库 | 推荐写法（简短前缀） | 完整上游域名写法 |
| --- | --- | --- |
| **Docker Hub 官方** | `reg.example.com/nginx:alpine` | `reg.example.com/docker.io/nginx:alpine` |
| **Docker Hub 常规** | `reg.example.com/bitnami/redis:latest` | `reg.example.com/docker.io/bitnami/redis:latest` |
| **GHCR** (`ghcr.io`) | `reg.example.com/ghcr/<owner>/<repo>:<tag>` | `reg.example.com/ghcr.io/<owner>/<repo>:<tag>` |
| **GCR** (`gcr.io`) | `reg.example.com/gcr/<project>/<repo>:<tag>` | `reg.example.com/gcr.io/<project>/<repo>:<tag>` |
| **Quay** (`quay.io`) | `reg.example.com/quay/<org>/<repo>:<tag>` | `reg.example.com/quay.io/<org>/<repo>:<tag>` |
| **Kubernetes** (`registry.k8s.io`) | `reg.example.com/k8s/<image>:<tag>` | `reg.example.com/registry.k8s.io/<image>:<tag>` |

---

## 界面预览

直接访问代理域名即可打开内置 Web UI，顶部导航提供 **首页（快速开始 + 镜像命令转换器）**、**Docker / K8s 全局配置** 与 **上游仓库支持情况** 三个视图：

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Docker / Kubernetes 全局配置</strong><br /><sub>含 containerd 透明加速脚本与本地 Base64 生成</sub></p>
      <img src="docs/images/ui-config.png" alt="Docker / K8s 全局配置" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>上游仓库支持情况</strong><br /><sub>5 大上游规则速查，点击示例直达转换器</sub></p>
      <img src="docs/images/ui-registries.png" alt="上游仓库支持情况" />
    </td>
  </tr>
</table>

---

## 工作原理与安全设计

```mermaid
flowchart LR
    C["Docker / K8s 客户端"] -->|"1. Basic Auth (自有账号)"| W["Cloudflare Worker"]
    W -->|"2. 常量时间校验并剥离凭据"| R["路径路由与重写"]
    R -->|"3. 后台换取 Bearer Token (Cache)"| A["上游 Auth 服务器"]
    R -->|"4. 携带上游 Token 请求 Manifest / Blob"| U["Docker Hub / GHCR / GCR / Quay / K8s"]
    U -->|"5. 内部跟随 302 (剥离 Auth) 流式返回"| C
```

- **凭据隔离**：客户端自有 `AUTH_USER` / `AUTH_PASS` 仅在 Worker 边缘节点校验，绝不发送给任何上游仓库或对象存储预签名链接。
- **可选提额**：配置 `DOCKER_USER` 与 `DOCKER_PAT` 时，Worker 仅在向 `auth.docker.io` 请求 Token 时附带该凭据，其余上游始终保持匿名请求。

---

## 3 分钟快速部署

### 第 1 步：导入仓库到 Cloudflare Workers

进入 **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Import a repository**，选择本仓库直接部署：
- **构建命令**：留空（零构建）
- **部署命令**：保持默认 `npx wrangler deploy`

### 第 2 步：配置环境变量与密钥

进入部署后的 Worker → **Settings** → **Variables and Secrets**，添加以下必填 Secret：

| 名称 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `AUTH_USER` | Secret | **是** | 客户端 `docker login` 使用的自有账号 |
| `AUTH_PASS` | Secret | **是** | 客户端 `docker login` 使用的自有密码 |

<details>
<summary>展开查看可选配置项（域名限制、Token 缓存、Docker Hub 提额）</summary>

| 名称 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `CUSTOM_DOMAIN` | Text | 空（不限制） | 限制允许访问的域名（如 `reg.example.com`）；若设为根域名 `example.com`，自动向下兼容 `ghcr/gcr/quay/k8s.example.com` 多子域名模式 |
| `TOKEN_CACHE_TTL` | Text | `300` | 上游 Bearer Token 边缘缓存秒数（默认 5 分钟） |
| `DOCKER_USER` | Secret | 无 | Docker Hub 用户名（仅用于 `auth.docker.io` 提升拉取配额） |
| `DOCKER_PAT` | Secret | 无 | Docker Hub Personal Access Token（仅用于 `auth.docker.io`） |

</details>

### 第 3 步：绑定 1 个自定义域名

进入 **Settings** → **Domains & Routes** → **Add** → **Custom Domain**，绑定 1 个自定义域名（如 `reg.example.com`）。绑定完成后可按需关闭默认的 `*.workers.dev` 入口。

---

## 使用与测试

```bash
# 1. 验证未认证请求会被 401 拦截
curl -i https://reg.example.com/v2/

# 2. 只需登录一次！
docker login reg.example.com -u <AUTH_USER>

# 3. 拉取全部 5 大仓库镜像
docker pull reg.example.com/nginx:alpine
docker pull reg.example.com/bitnami/redis:latest
docker pull reg.example.com/ghcr/linuxserver/nginx:latest
docker pull reg.example.com/gcr/google-containers/pause:3.2
docker pull reg.example.com/quay/prometheus/node-exporter:latest
docker pull reg.example.com/k8s/pause:3.9
```

<details>
<summary>本地开发与 Web UI 预览</summary>

在项目根目录创建 `.dev.vars`（已在 `.gitignore` 中忽略）：

```env
AUTH_USER=demo
AUTH_PASS=demo
CUSTOM_DOMAIN=
```

运行本地开发服务器：

```bash
npx wrangler dev
```

浏览器访问 `http://localhost:8787` 即可预览 Web UI，访问 `http://localhost:8787/v2/` 可验证 401 Basic Auth 鉴权。

</details>

---

<div align="center">

**适用场景**：个人 NAS / 服务器镜像加速 · 团队私有镜像代理 · Kubernetes / k3s 集群节点透明加速

如果这个项目对你有帮助，欢迎点一个 ⭐️ Star！

</div>
