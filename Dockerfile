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

# Pinned yt-dlp one-file binary for musl, checked against the release's SHA2-256SUMS (ADR 0005).
# Renovate bumps the version (ADR 0012).
FROM ${NODE_IMAGE} AS ytdlp
ARG YTDLP_VERSION=2026.12.06
RUN apk add --no-cache curl
WORKDIR /ytdlp
RUN release="https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}" \
 && curl -fsSL -o yt-dlp_musllinux "${release}/yt-dlp_musllinux" \
 && curl -fsSL -o SHA2-256SUMS "${release}/SHA2-256SUMS" \
 && grep '  yt-dlp_musllinux$' SHA2-256SUMS | sha256sum -c - \
 && mv yt-dlp_musllinux /yt-dlp \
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

# Set by CI to the release version (ADR 0012); declared late so it doesn't bust the layer cache.
ARG APP_VERSION=""
ENV APP_VERSION=${APP_VERSION}

# HOME is set because an arbitrary PUID has no passwd entry.
ENV NODE_ENV=production \
    HOME=/config \
    XDG_CACHE_HOME=/config/cache \
    UMASK=002 \
    PORT=8080
EXPOSE 8080
VOLUME ["/downloads", "/config"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/jobs`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["/sbin/tini", "--", "/entrypoint.sh"]
