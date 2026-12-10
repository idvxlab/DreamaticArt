FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
COPY tsconfig.base.json ./
RUN npm ci
ENV DREAMATIC_WEB_BASE=/art/
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-noto-cjk ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
COPY .pi ./.pi
COPY scripts/cloud-admin.mjs scripts/cloud-bootstrap-admin.mjs scripts/cloud-migrate-project.mjs ./scripts/
RUN node --input-type=module -e "import {chmod} from 'node:fs/promises'; import ffprobe from '@ffprobe-installer/ffprobe'; await chmod(ffprobe.path,0o755)"
ENV NODE_ENV=production DREAMATIC_MODE=cloud HOST=0.0.0.0 PORT=4310 DREAMATIC_CONFIG_DIR=/data/config DREAMATIC_WORKSPACE=/data/workspace
RUN mkdir -p /data/config /data/workspace && chown -R node:node /data && chmod 700 /data/config /data/workspace
USER node
EXPOSE 4310
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4310/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
