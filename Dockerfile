FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@11.25.0 && pnpm install --frozen-lockfile --ignore-scripts
COPY demo demo
COPY plugin plugin
COPY tsconfig.json ./
RUN npm run build

FROM nginx:1.28-alpine AS demo
COPY --from=build /src/demo/dist /usr/share/nginx/html
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf

FROM grafana/otel-lgtm:0.35.0 AS lgtm
COPY --from=build /src/plugin/dist /data/grafana/plugins/local-faroreplay-panel
COPY infra/dashboard-provider.yaml /otel-lgtm/grafana/conf/provisioning/dashboards/replay.yaml
COPY infra/dashboard.json /etc/replay-lab/dashboards/replay.json

FROM mcr.microsoft.com/playwright:v1.56.1-noble AS e2e
WORKDIR /tests
RUN npm install --no-audit --no-fund @playwright/test@1.56.1
COPY tests/replay.spec.ts .
CMD ["npx","--no-install","playwright","test","replay.spec.ts","--workers=1","--reporter=list"]
