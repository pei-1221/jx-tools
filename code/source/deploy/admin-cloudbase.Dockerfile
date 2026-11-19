# Build context: code/source after npm run ci, or the allowlisted preview archive.
# Runtime tag availability must be checked before deployment.
FROM node:24.22.2-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
# Runtime has no build glob parser. Its mitigation is checked in the full build/CI stage.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server ./server
COPY dist-admin ./dist
ENV NODE_ENV=production JX_STORAGE=cloudbase JX_PORT=8787 JX_STATIC_ROOT=/app/dist
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=6s --start-period=30s CMD node server/health-check.ts
CMD ["node", "server/entry.ts"]
