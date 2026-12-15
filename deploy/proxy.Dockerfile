# The public entry point: builds the client, then serves it with Caddy and proxies /api to the API.
# Build context: the repository root (docker compose sets it).

FROM node:22-alpine AS client
WORKDIR /client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build \
 && node scripts/caddy-site.mjs dist /site.caddy \
 # the static-host copies of the headers and routes are not needed (and not served) here
 && rm -f dist/_headers dist/_redirects dist/security-headers.json

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=client /site.caddy /etc/caddy/site.caddy
COPY --from=client /client/dist /srv
