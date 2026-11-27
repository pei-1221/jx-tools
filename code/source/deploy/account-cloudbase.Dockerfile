FROM node:24.22.3-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json THIRD-PARTY-LICENSES.txt ./
ADD runtime-dependencies.tar.gz ./
COPY server ./server
COPY legal ./legal
COPY start.mjs ./
ENV NODE_ENV=production PORT=9000 \
    JX_SES_REGION=ap-hongkong JX_SES_TEMPLATE_ID=237757 JX_SES_FROM=login@notify.jianxutools.cn \
    JX_ACCOUNT_TERMS_FILE=/app/legal/terms.md JX_ACCOUNT_PRIVACY_FILE=/app/legal/privacy.md
USER node
EXPOSE 9000
CMD ["node", "start.mjs"]
