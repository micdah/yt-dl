# syntax=docker/dockerfile:1

# Alpine: its ffmpeg is a fraction of Debian's, which pulls in LLVM, Mesa and more (ADR 0004).
ARG NODE_IMAGE=node:26-alpine

# Web assets.
FROM ${NODE_IMAGE} AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts tsconfig.json ./
COPY src/shared ./src/shared
COPY src/web ./src/web
RUN npm run build

# Production dependencies only.
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Pinned, checksum-verified yt-dlp one-file binary for musl (ADR 0005).
FROM ${NODE_IMAGE} AS ytdlp
ARG YTDLP_VERSION=2026.12.06
ARG YTDLP_SHA256=de21a46c4d117fcf3f5385772a25e906923718a0d9540a5826abb8c77eeead80
RUN apk add --no-cache curl
RUN curl -fsSL -o /yt-dlp \
      "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_musllinux" \
 && echo "${YTDLP_SHA256}  /yt-dlp" | sha256sum -c - \
 && chmod 755 /yt-dlp

FROM ${NODE_IMAGE} AS runtime
# The setpriv package is util-linux's (BusyBox's applet lacks the entrypoint's flags); bash runs the entrypoint.
RUN apk add --no-cache bash ca-certificates ffmpeg setpriv tini \
 && mkdir -p /downloads /config
COPY --from=ytdlp /yt-dlp /opt/yt-dlp/yt-dlp
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src/shared ./src/shared
COPY src/server ./src/server
COPY --from=web /app/dist/web ./dist/web
COPY docker/entrypoint.sh /entrypoint.sh

ENV NODE_ENV=production \
    HOME=/config \
    XDG_CACHE_HOME=/config/cache \
    PUID=1000 \
    PGID=1000 \
    UMASK=002 \
    PORT=8080
EXPOSE 8080
VOLUME ["/downloads", "/config"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/jobs`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["/sbin/tini", "--", "/entrypoint.sh"]
