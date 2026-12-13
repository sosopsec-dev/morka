# MORKA game server (WebSocket + SQLite). The client is static and goes to itch.io.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY shared ./shared
ENV NODE_ENV=production PORT=8787 DB_PATH=/data/morka.sqlite
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "server/index.js"]
