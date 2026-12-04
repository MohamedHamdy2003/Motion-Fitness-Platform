FROM node:24-bookworm-slim AS prod-deps
WORKDIR /ai
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --maxsockets=5 --fetch-retries=5

FROM node:24-bookworm-slim AS build
WORKDIR /ai
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --maxsockets=5 --fetch-retries=5
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /ai
COPY package.json ./
COPY --from=prod-deps /ai/node_modules ./node_modules
COPY --from=build /ai/dist ./dist
USER node
EXPOSE 3001
CMD ["node", "dist/server.js"]
