# Single image: API + WebSocket + built React app (+ optional in-process email worker).
# Used by the free-tier deploy (render.yaml). Local dev still uses docker-compose.
FROM node:22-alpine AS client
WORKDIR /client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:22-alpine AS server
WORKDIR /app
COPY server/package*.json ./
RUN npm ci
COPY server/tsconfig*.json ./
COPY server/src ./src
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production CLIENT_DIST=/app/public
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=server /app/dist ./dist
COPY server/migrations ./migrations
COPY --from=client /client/dist ./public
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
