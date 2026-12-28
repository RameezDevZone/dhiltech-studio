# Dhil Tech Studio image: Node + Playwright's Chromium (with fonts/deps) + ffmpeg.
#   docker compose --profile studio up -d --build
# A phone on USB can't be reached from this image on Windows or macOS: run the Studio on the
# computer itself (npm run studio) for 📱 Phone studio.
FROM mcr.microsoft.com/playwright:v1.64.1-noble

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /studio

# Dependencies first, so code changes don't reinstall them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY apps/skillstar/media-kit/package.json apps/skillstar/media-kit/package-lock.json apps/skillstar/media-kit/
RUN cd apps/skillstar/media-kit && npm ci --no-audit --no-fund

COPY . .

ENV NODE_ENV=production \
    STUDIO_BIND=0.0.0.0 \
    STUDIO_PORT=4747 \
    HOME=/tmp
EXPOSE 4747
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4747/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "bin/studio.mjs", "serve"]
