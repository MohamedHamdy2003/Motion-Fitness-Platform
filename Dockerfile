FROM node:24-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --maxsockets=5 --fetch-retries=5

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --maxsockets=5 --fetch-retries=5
COPY tsconfig*.json ./
COPY src ./src
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/infrastructure/database/seeds/data ./dist/infrastructure/database/seeds/data
COPY --from=build /app/src/infrastructure/mail/templates ./dist/infrastructure/mail/templates
USER node
EXPOSE 3100
CMD ["node", "dist/main.js"]
