# Image for the experiments in docs/research (not the app image).
FROM node:26-slim

ARG YTDLP_VERSION=2026.12.06
ARG YTDLP_SHA256=babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl procps \
 && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL -o /usr/local/bin/yt-dlp \
      "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_linux" \
 && echo "${YTDLP_SHA256}  /usr/local/bin/yt-dlp" | sha256sum -c - \
 && chmod +x /usr/local/bin/yt-dlp

WORKDIR /work
