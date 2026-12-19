# Multi-stage production build for Sendora
FROM node:24-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/

RUN npm ci --prefix server && npm ci --prefix client

COPY server ./server
COPY client ./client

RUN npm run build --prefix server && npm run build --prefix client

FROM node:24-alpine AS runner
WORKDIR /app/server
ENV NODE_ENV=production

RUN addgroup -S sendora && adduser -S sendora -G sendora

COPY --from=builder /app/server/package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/server/dist ./dist
COPY --from=builder /app/client/dist ../client/dist

RUN mkdir -p /app/server/data && chown -R sendora:sendora /app
USER sendora

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "dist/index.js"]
