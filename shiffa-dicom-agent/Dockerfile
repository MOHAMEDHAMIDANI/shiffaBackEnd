# Shiffa imaging gateway agent. Dependencies are installed inside the image
# (never bind-mount node_modules from Windows: better-sqlite3 is native code).
FROM node:20-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY agent.js local-app.js ./

ENV NODE_ENV=production \
    DATA_DIR=/data
VOLUME ["/data"]

CMD ["node", "agent.js"]
