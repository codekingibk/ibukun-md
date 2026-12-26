# IBUKUN MD control room + WhatsApp bot
FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    npm_config_maxsockets=8 \
    npm_config_loglevel=error

WORKDIR /app

# Install dependencies first so source edits reuse the cached layer.
COPY package.json package-lock.json .npmrc ./
COPY cantarelllaa-1.2.2.tgz ./
COPY vendor ./vendor
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# App source (sanitized public tree; no secrets or sessions live here).
COPY . .

# Writable runtime directories.
RUN mkdir -p sessions temp database/backups database/dashboard output \
    && chown -R node:node /app
USER node

EXPOSE 3000

CMD ["node", "dashboard/server.js"]
