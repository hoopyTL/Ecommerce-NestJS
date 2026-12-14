# syntax=docker/dockerfile:1

FROM node:22-alpine
WORKDIR /app

RUN apk add --no-cache openssl libc6-compat \
  && mkdir -p /app/upload \
  && chown -R node:node /app

USER node

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci && npm cache clean --force

COPY --chown=node:node tsconfig.json tsconfig.build.json nest-cli.json ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node src ./src

RUN npx prisma generate && NODE_OPTIONS="--max-old-space-size=4096" npm run build

ENV NODE_ENV=production

EXPOSE 3000

CMD ["node", "dist/src/main"]
