# Faro replay lab

A Vite + React order page records browser interactions with Faro. Nginx proxies same-origin OTLP/HTTP log requests to the collector in the LGTM container. The collector writes to Loki, and a provisioned Grafana dashboard replays the stored rrweb events in a custom panel.

The demo adds the recorder in a React effect so its first DOM snapshot includes the mounted order screen. Grafana uses the same timing for recording its own frontend. [Grafana recorder initialization](https://github.com/grafana/grafana/blob/886f6bc4d3124e5ee0f411aad6dea29f18755f0d/public/app/core/services/echo/backends/grafana-javascript-agent/GrafanaJavascriptAgentBackend.ts)

## Run locally

Start the stack with Docker Compose.

```sh
docker compose up --build -d --wait
```

Open the [order desk](http://localhost:5178), place an order, and note the confirmation number. Open the [replay dashboard](http://localhost:3310/d/faro-replay-lab/session-replay), refresh the dashboard, choose a recording, and select **Play from start**. The confirmation number appears inside the reconstructed page.

## End-to-end test

```sh
docker compose --profile test run --build --rm e2e
```

Playwright places an order, observes the full snapshot and the unique order number in real OTLP requests, queries Loki through Grafana for the matching recording, and checks the reconstructed order inside the replay iframe. Compose starts dependencies for the test. Use `docker compose down` to stop the lab.

## Plugin and query

The plugin entry point is `plugin/module.tsx`. Grafana loads its SystemJS module from the LGTM plugins directory. The dashboard in `infra/dashboard.json` queries the bundled Loki data source and formats each line as three tab-separated fields containing the recording ID, sequence, and rrweb JSON. The panel groups the rows by recording, orders them numerically, discards identical retries, and reports gaps or conflicting events.

The dashboard queries up to 5,000 rows in the selected time range. Select a narrower range if the panel reports a missing snapshot or gap caused by the query limit, or widen the range if the recording started before it. The demo is sized for short local recordings. Larger snapshots are subject to Loki's per-entry structured metadata limits. The demo exposes only synthetic menu and order text, retains Faro input masking, and publishes the anonymous viewer and order page on loopback.

To build outside Docker, use Node 22.14 or newer and pnpm 11.25.0. Run `pnpm install --frozen-lockfile`, `pnpm build`, and `pnpm test`. The built Grafana plugin is in `plugin/dist/`. Override the host ports using `GRAFANA_PORT` and `DEMO_PORT`.

## Tailscale

Set `TAILSCALE_IP` in the local `.env` file to the address from `tailscale ip -4`, then start the additional listener:

```sh
docker compose -f compose.yaml -f compose.tailscale.yaml up -d tailnet
```

On a device connected to the tailnet, open `http://<tailscale-ip>:5178/` for the demo and `http://<tailscale-ip>:3310/d/faro-replay-lab/session-replay` for playback. Tailnet members with access to port 3310 can view the lab's recordings. The listener preserves localhost access and forwards the browser's same-origin OTLP requests. Use both Compose files when stopping the full stack.
