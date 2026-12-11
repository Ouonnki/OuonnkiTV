# 多阶段构建
# 第一阶段：构建应用
# Node 22：与 CI 一致（undici 传递依赖要求 >=22.19），且自带新版 npm 修复基础镜像 CVE
FROM node:22-alpine AS builder

# 构建参数
ARG BUILD_DATE
ARG VCS_REF
ARG VERSION

# 设置工作目录
WORKDIR /app

# 安装 pnpm
RUN npm install -g pnpm@10.15.1

# 复制依赖声明及 .npmrc（确保私有源/registry 配置在安装时生效）
# 对于 pnpm workspace，必须在安装前复制 workspace 清单和全部子包 package.json，
# 否则 workspace 子包的依赖（例如各包的 tsup）不会被安装。
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/cms-core/package.json packages/cms-core/package.json
COPY packages/persistence-core/package.json packages/persistence-core/package.json

# 安装依赖（使用 frozen-lockfile 保证与锁文件一致，不生成新锁）
RUN pnpm install --frozen-lockfile

# 复制源代码
COPY . .

# 构建应用
RUN pnpm build

# 第二阶段：运行时环境
FROM node:22-alpine AS production

# Re-declare ARGs for use in labels
ARG BUILD_DATE
ARG VCS_REF
ARG VERSION

# 添加标签
LABEL org.opencontainers.image.title="OuonnkiTV"
LABEL org.opencontainers.image.description="OuonnkiTV Web Application"
LABEL org.opencontainers.image.version=${VERSION}
LABEL org.opencontainers.image.created=${BUILD_DATE}
LABEL org.opencontainers.image.revision=${VCS_REF}
LABEL org.opencontainers.image.source="https://github.com/Ouonnki/OuonnkiTV"

# 自托管默认禁用分析；docker run/compose 可显式设为 false 覆盖
ENV OKI_DISABLE_ANALYTICS=true

# 安装 nginx 和 supervisor，并清理缓存
RUN apk add --no-cache nginx supervisor && \
    rm -rf /var/cache/apk/*

# 创建必要的目录
RUN mkdir -p /run/nginx /var/log/supervisor /app

# 设置工作目录
WORKDIR /app

# 复制代理服务器文件和共享模块
COPY proxy-server.js ./
COPY shared/ ./shared/
COPY scripts/generate-runtime-config.mjs ./scripts/generate-runtime-config.mjs
# 服务端持久化核心（builder 阶段已构建；不复制 package.json，模块类型由 /app/package.json 决定）
COPY --from=builder /app/packages/persistence-core/dist ./packages/persistence-core/dist
# 持久化数据卷默认目录
RUN mkdir -p /data
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# 创建最小 package.json 确保 Node.js 以 ESM 模式解析 .js 文件
RUN echo '{"type":"module"}' > package.json

# 只安装代理所需的依赖（使用 npm 而非 pnpm，避免额外安装 pnpm）
# 依赖树经 docker/proxy/package-lock.json 固定，npm ci 保证可复现、不漂移
COPY docker/proxy/package.json docker/proxy/package-lock.json ./proxy-deps/
RUN cd proxy-deps && \
    npm ci --omit=dev --no-audit --no-fund && \
    mv node_modules /app/node_modules && \
    cd /app && rm -rf proxy-deps && \
    npm cache clean --force && \
    # 运行时只需要 node 本体执行 proxy-server；npm 自带依赖树是扫描告警大头，直接移除
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# 复制构建产物到 nginx 静态文件目录
COPY --from=builder /app/dist /usr/share/nginx/html

# 复制配置文件
COPY nginx.conf /etc/nginx/nginx.conf
COPY supervisord.conf /etc/supervisord.conf

RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# 暴露端口
EXPOSE 80

# 容器启动时生成前端运行时配置，再启动 nginx 和代理服务器
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
