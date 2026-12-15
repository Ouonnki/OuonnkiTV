# 部署指南

本文档详细介绍 OuonnkiTV 的各种部署方式和更新同步方法。

---

## Docker 部署

### 方式一：Docker Compose（推荐）

```bash
# 首次部署或代码更新后构建并启动
docker-compose up -d --build
```

**环境变量配置**（可选）：

1. 复制环境变量示例文件：

   ```bash
   cp .env.example .env
   ```

2. 编辑 `.env` 文件进行自定义配置：

   ```env
   # 初始视频源（单行 JSON 格式）
   OKI_INITIAL_VIDEO_SOURCES=[{"name":"示例源","url":"https://api.example.com","isEnabled":true}]

   # TMDB API Token（可选，启用 TMDB 智能模式，申请方式见下方链接）
   OKI_TMDB_API_TOKEN=your_tmdb_token

   # TMDB API 基础地址（可选，支持相对路径）
   OKI_TMDB_API_BASE_URL=https://api.themoviedb.org/3

   # TMDB 图片基础地址（可选，支持相对路径）
   OKI_TMDB_IMAGE_BASE_URL=https://image.tmdb.org/t/p/

   # 禁用分析（建议开启）
   OKI_DISABLE_ANALYTICS=true

   # 访问密码（可选）
   OKI_ACCESS_PASSWORD=your_secure_password
   ```

   > 中国大陆网络环境如遇 TMDB 官方域名访问不稳定，建议改为：
   >
   > `OKI_TMDB_API_BASE_URL=https://api.tmdb.org`
   >
   > `OKI_TMDB_IMAGE_BASE_URL=https://image.tmdb.org`

   > 📘 完整环境变量说明 → [配置管理](./configuration.md)
   > 📘 TMDB Token 申请方法 → [TMDB API Key 申请指南](./tmdb-key.md)

3. 首次构建并启动：
   ```bash
   docker-compose up -d --build
   ```

环境变量由容器在**启动时**读取。只修改 `.env` 后，重建容器即可，无需重建镜像：

```bash
docker-compose up -d --force-recreate
```

### 服务端持久化（可选）

Docker 部署支持服务端持久化：收藏、观看历史、搜索历史、设置、视频源与订阅同步到容器 `/data` 数据卷，跨浏览器与跨设备可用。未配置时应用保持本地模式，行为与之前完全一致。

**启用步骤：**

1. 生成管理员密码哈希：

   ```bash
   pnpm build  # 确保 packages/persistence-core 已构建
   printf '<你的管理密码>\n<你的管理密码>\n' | node scripts/generate-admin-hash.mjs
   # 或交互式运行：node scripts/generate-admin-hash.mjs
   ```

2. 生成随机会话密钥：

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. 将两个变量加入 `.env` 或 Compose `environment`：

   ```env
   ADMIN_PASSWORD_HASH=pbkdf2$100000$...$...
   SESSION_SECRET=<64 位十六进制随机串>
   ```

   这两个变量是服务端秘密，不使用 `OKI_` 前缀，不会进入前端构建产物。两者必须同时配置，缺一不启用。

4. 重建容器：

   ```bash
   docker-compose up -d --force-recreate
   ```

5. 打开应用「设置 → 个人配置 → 数据同步」，使用管理员密码登录。登录后首次同步会自动把本地数据上传到服务端；此后收藏、观看历史、搜索历史、设置、视频源与订阅的修改会自动后台同步，标签页回到前台时也会拉取其他设备的更新。

**数据与备份：**

- 管理员状态保存在 `ouonnkitv-data` 卷的 `persistence/admin/state.json`。启用[家庭账号](household.md)后，成员目录和每个成员的数据分别保存在 `persistence/` 下的独立目录。迁移整个家庭时请备份完整数据卷。
- 容器更新、重建均不丢数据；删除数据卷 `docker volume rm ouonnkitv-data` 才会清空。
- 备份即拷贝该卷；恢复时放回原路径并重建容器。
- 单个状态文档上限 2 MiB，超限时应用会提示清理历史或导出备份。

**回滚：** 清空这两个环境变量并重建容器即回到本地模式；`/data` 卷保留，重新配置后可继续使用。

**安全提示：** Session Cookie 为 HttpOnly + SameSite=Lax；HTTPS 反代部署时自动附加 Secure。明文 HTTP 部署下 Cookie 可被同网络嗅探，生产环境建议配置 TLS 反向代理。管理员密码与前端访问密码（`OKI_ACCESS_PASSWORD`）相互独立、同时生效。

### 方式二：预构建镜像（快速启动）

提供 Docker Hub 和 GitHub Container Registry 两个镜像源：

```bash
# Docker Hub（推荐国内用户）
docker pull archiewang0307/ouonnkitv:latest
docker run -d --name ouonnkitv -p 3000:80 \
  -e 'OKI_INITIAL_VIDEO_SOURCES=[{"name":"示例源","url":"https://api.example.com","isEnabled":true}]' \
  -e 'OKI_DISABLE_ANALYTICS=true' \
  archiewang0307/ouonnkitv:latest

# GitHub Container Registry
docker pull ghcr.io/ouonnki/ouonnkitv:latest
docker run -d --name ouonnkitv -p 3000:80 \
  --env-file .env \
  ghcr.io/ouonnki/ouonnkitv:latest

# 访问 http://localhost:3000
```

**可用镜像标签：**

| 标签             | 说明                            |
| ---------------- | ------------------------------- |
| `X.Y.Z`（如 2.6.0） | 对应版本 tag 的构建          |
| `X.Y`（如 2.6）   | 同一小版本的最新 patch 构建   |
| `latest`         | 最新版本 tag 的构建             |
| `sha-abc1234`    | 带 7 位提交哈希的精确标签       |

镜像仅在推送 `v*.*.*` 版本 tag 时构建（见 `.github/workflows/ci-cd.yml`），不随 main 分支推送生成标签。

预构建镜像支持全部 `OKI_*` 环境变量。可用 `-e`、`--env-file` 或 Compose 的 `environment` 传入；修改后必须删除并重建容器，不能只执行 `docker restart`。

使用预构建镜像的 Compose 示例：

```yaml
services:
  ouonnkitv:
    image: ghcr.io/ouonnki/ouonnkitv:latest
    container_name: ouonnkitv
    restart: unless-stopped
    ports:
      - '9321:80'
    environment:
      OKI_INITIAL_VIDEO_SOURCES: >-
        [{"name":"示例源","url":"https://api.example.com","isEnabled":true}]
      OKI_TMDB_API_TOKEN: ${OKI_TMDB_API_TOKEN:-}
      OKI_DISABLE_ANALYTICS: 'true'
```

若使用 `.env`，执行 `docker compose up -d --force-recreate` 让修改后的变量进入新容器。

旧版镜像升级步骤：

1. 拉取包含运行时环境变量支持的新版镜像。
2. 删除旧容器，不删除浏览器本地数据。
3. 使用原端口和新的 `-e` / `--env-file` 参数创建容器。
4. 浏览器刷新页面；初始配置变化时，应用会重新执行一次初始内容导入。若需完全替换已有本地配置，请在应用内执行「恢复默认配置」。

> `feixiangii/ouonnkitv` 是其他使用者发布的旧镜像，不包含本项目新版运行时配置能力。

---

## 新版环境变量对部署方式的影响

所有部署方式继续使用相同的 `OKI_*` 变量名、JSON 格式和配置优先级，但生效阶段不同。

| 部署方式                | 新版影响                                               | 修改变量后操作                          |
| ----------------------- | ------------------------------------------------------ | --------------------------------------- |
| Docker 预构建镜像       | **有改进**：新增容器启动时读取环境变量                 | 删除并重建容器；无需重建镜像            |
| Docker Compose 本地构建 | **有调整**：应用配置从 `build.args` 移到 `environment` | `docker-compose up -d --force-recreate` |
| Vercel                  | **不影响**：仍在 Vite 构建时读取                       | 保存变量后 Redeploy                     |
| Cloudflare Pages        | **不影响**：仍在构建时读取                             | 保存变量后重新部署                      |
| Netlify                 | **不影响**：仍在构建时读取                             | 保存变量后重新部署                      |
| 本地开发                | **不影响**：仍从 `.env` 读取                           | 重启 `pnpm dev`                         |

上表适用于前端公开配置。服务端持久化由容器或函数在运行时读取配置。Docker 使用数据卷，Vercel、Cloudflare Pages 和 Netlify 使用 [Upstash Redis](#serverless-持久化配置)。单独运行 `pnpm dev` 时保持本地模式。

Docker 运行时配置优先于镜像中可能存在的构建时配置；其他部署没有运行时配置文件时，自动回退到 Vite 构建时环境变量。

上游更新检测的 `OKI_UPDATE_MANIFEST_URL` 同样遵循该规则：Docker 在容器启动时读取（docker-compose.yml 已默认指向上游 changelog.json），其他部署在构建时读取，详见[配置管理](./configuration.md#-上游更新检测)。

---

## Vercel 部署

点击下方按钮，一键部署到 Vercel：

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/Ouonnki/OuonnkiTV&build-command=pnpm%20build&install-command=pnpm%20install&output-directory=dist)

**部署步骤：**

1. Fork 本仓库到您的 GitHub 账户
2. 登录 Vercel，点击 "New Project"
3. 导入您的 GitHub 仓库
4. 配置构建选项（通常自动识别）：
   - Install Command: `pnpm install`
   - Build Command: `pnpm build`
   - Output Directory: `dist`
5. （可选）配置环境变量（参考 [配置管理](./configuration.md)，TMDB Token 申请参考 [TMDB API Key 申请指南](./tmdb-key.md)）
6. 点击 "Deploy" 开始部署

> 修改环境变量后请重新部署。需要跨设备同步时，按下方说明配置持久化。
>
> 本仓库默认只在发版 tag（`v*.*.*`）时触发 Vercel 生产部署（`vercel.json` 中 `git.deploymentEnabled: false`）。Fork 或自行导入后若希望跟随推送自动部署，删除该配置或设为 `true`。

## Serverless 持久化配置

Vercel、Cloudflare Pages、Netlify 均可选用 Upstash Redis。未配置时保留本地模式。生产站点、测试站点和不同管理员应使用独立数据库，复用同一个数据库会共享同步数据和登录限流记录。

1. 在 [Upstash 控制台](https://console.upstash.com/) 创建 Redis 数据库，复制 HTTPS REST 地址和读写令牌，分别用作 `UPSTASH_REDIS_REST_URL` 和 `UPSTASH_REDIS_REST_TOKEN`。Vercel 也可从项目 Storage 集成 Upstash for Redis，自动注入的 `KV_REST_API_URL` 和 `KV_REST_API_TOKEN` 可直接使用。
2. 按[配置指南](./configuration.md#服务端持久化变量)生成 `ADMIN_PASSWORD_HASH` 和 `SESSION_SECRET`。将完整哈希（包括所有 `$` 字符）和随机会话密钥与两项 Redis 凭据一起配置在对应平台。不要加 `OKI_` 前缀。

   | 平台 | 配置位置 |
   | --- | --- |
   | Vercel | 项目 Settings → Environment Variables，选择目标部署环境。 |
   | Cloudflare Pages | 项目 Settings → Variables and Secrets，选择 Production 或 Preview，使用 [Encrypt 保存秘密](https://developers.cloudflare.com/pages/functions/bindings/#secrets)。 |
   | Netlify | 项目 Environment variables，选择目标部署环境，作用域需包含 [Functions](https://docs.netlify.com/build/functions/environment-variables/) 或全部作用域。 |

3. 保存后重新部署，打开站点的 `/api/storage-status`。正常应返回 `configured: true`、`available: true` 和 `driver: "upstash-redis"`。如果返回 HTML 或 404，检查是否同时部署了函数。若 `configured` 为 false，检查函数是否能读取四个变量。若只有 `available` 为 false，检查 Redis 地址、令牌和网络连接。
4. 使用 HTTPS 打开「设置 → 个人配置 → 数据同步」，输入生成哈希时使用的密码。首次登录会合并本地和服务端数据，之后自动同步。可在另一浏览器登录同一站点确认收藏和历史已恢复。

**数据与备份：**

- Upstash Redis 按用户保存状态，每份文档上限 2 MiB。管理员使用 `oki:sync:admin:state`，家庭成员分别使用 `oki:sync:<成员 ID>:state`。
- 家庭迁移需要一并备份成员目录 `oki:sync:_oki_household_v1:state` 和各账号的状态。请妥善保管包含密码哈希和源配置的备份。管理员或本地访客也可以通过[个人备份](usage.md#数据迁移)迁移自己的观看记录。
- 登录限流与同步状态共用同一 Redis（限流 key `oki:sync:ratelimit:*`，15 分钟窗口 5 次失败自动封禁）。

**回滚：** 删除 `ADMIN_PASSWORD_HASH` 与 `SESSION_SECRET` 并 Redeploy 即回到本地模式；Redis 数据保留，重新配置后可继续使用。

---

## Cloudflare Pages 部署

**部署步骤：**

1. Fork 本仓库到您的 GitHub 账户
2. 登录 Cloudflare Dashboard，进入 **Workers & Pages**
3. 点击 **Create application** -> **Pages** -> **Connect to Git**
4. 选择您的仓库
5. 配置构建选项：
   - **Framework preset**: 选择 `Vite`
   - **Build command**: `pnpm run build`
   - **Build output directory**: `dist`
6. 点击 **Save and Deploy**

可选的[服务端持久化](#serverless-持久化配置)使用仓库根目录下的 `functions/api/[[path]].ts`。请从仓库根目录构建并部署 Pages Functions，仅上传 `dist` 静态文件无法提供同步接口。`/proxy` 仍由原函数处理。

[Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/) 受 [Workers 套餐资源限制](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)。部署后请实际测试密码登录和常用数据量的同步，存储状态检查只会探测 Redis 连接。

---

## Netlify 部署

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/Ouonnki/OuonnkiTV)

**部署步骤：**

1. 点击上方按钮，或登录 Netlify 点击 "Add new site" -> "Import an existing project"
2. 连接 GitHub 并选择您的仓库
3. Netlify 会自动识别配置文件 (`netlify.toml`)，无需手动配置构建命令
4. 点击 **Deploy site**

可选的[服务端持久化](#serverless-持久化配置)由 `netlify/functions/persistence.ts` 声明状态、认证、家庭成员和同步接口，无需额外重写规则。保留 `netlify.toml` 中的函数目录与 `/proxy` 规则。

---

## 本地运行

**环境要求：**

- Node.js >= 22.19.0
- pnpm >= 10

**启动步骤：**

```bash
# 克隆仓库
git clone https://github.com/Ouonnki/OuonnkiTV.git
cd OuonnkiTV

# 安装依赖
pnpm install

# 启动开发服务器
pnpm dev

# 访问 http://localhost:3000
```

**构建生产版本：**

```bash
pnpm build       # 构建
pnpm preview     # 预览，访问 http://localhost:4173
```

---

## 更新同步

### Vercel 更新

Vercel 的 Git 自动部署默认关闭，生产环境只随发版更新：

1. **发版更新**：推送 `v*.*.*` tag 后，GitHub Actions 调用 Vercel Deploy Hook 重新部署生产分支
2. **手动更新**：进入 Vercel 项目控制台 → Deployments → 点击 "Redeploy"

发版前在 GitHub 仓库 Settings → Secrets and variables → Actions 中添加 `VERCEL_DEPLOY_HOOK`：打开 Vercel 项目 Settings → Git → Deploy Hooks，新建指向生产分支（通常是 `main`）的 Hook，复制生成的 URL。未配置该 secret 时发版流程会跳过 Vercel 部署并输出提示。

### Docker 更新

**Docker Compose 方式：**

```bash
docker-compose up -d --build
```

**预构建镜像方式：**

```bash
# 停止并删除旧容器
docker stop <container_id>
docker rm <container_id>

# 拉取最新镜像（选择其一）
docker pull archiewang0307/ouonnkitv:latest
docker pull ghcr.io/ouonnki/ouonnkitv:latest

# 运行新容器
docker run -d --name ouonnkitv -p 3000:80 --env-file .env archiewang0307/ouonnkitv:latest
```

### 本地更新

```bash
git pull origin main
pnpm install
pnpm dev
```

### Fork 同步

保持 Fork 仓库与上游同步：

#### 方式一：GitHub Action 自动同步（已内置）

项目内置了自动同步工作流（`.github/workflows/sync.yml`）：

- **触发时间**：每日 UTC 02:00 自动运行
- **手动触发**：进入 Fork 仓库的 Actions → 选择 "Sync Upstream" → Run workflow
- **同步策略**：若 `main` 分支无独立提交，则强制同步；否则跳过
- **注意事项**：自定义修改建议放在独立分支，避免在 `main` 分支直接修改

#### 方式二：GitHub 原生同步

1. 进入你的 Fork 仓库主页
2. 点击 "Sync fork" 按钮
3. 选择 "Update branch" 完成同步

**CLI 手动同步：**

```bash
git remote add upstream https://github.com/Ouonnki/OuonnkiTV.git  # 仅首次
git fetch upstream
git checkout main
git merge upstream/main  # 或使用 rebase
git push origin main
```
