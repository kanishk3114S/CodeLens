# The CodeLens API. Build context: server/.
# The tree-sitter grammar packages are used only for their .wasm files, so their native
# install scripts are skipped (--ignore-scripts): nothing is compiled.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health > /dev/null || exit 1
# SIGTERM drains running analyses (up to 10 s) and closes MongoDB before exiting.
STOPSIGNAL SIGTERM
CMD ["node", "dist/server.js"]
