FROM node:24.22.2-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig*.json vite.config.ts index.html ./
COPY src ./src
RUN npm run build

FROM node:24.22.2-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=9000
WORKDIR /app
COPY package.json ./
COPY server ./server
RUN npm ci --prefix server/cloud --omit=dev && npm cache clean --force
COPY src/admin/contracts.ts ./src/admin/contracts.ts
COPY src/operations/contracts.ts ./src/operations/contracts.ts
COPY --from=build /app/dist ./dist
USER node
EXPOSE 9000
CMD ["node", "server/cloud/start.ts"]
