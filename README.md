# Faro replay lab

Watch a browser session inside Grafana OSS. The app records a DOM snapshot and subsequent interactions with Grafana Faro, sends the events as OpenTelemetry logs, and stores them in Loki. A Grafana panel rebuilds the page and plays the interactions back with rrweb.

The repository includes the panel, a small Vite + React order page, and a Docker Compose stack that connects them. To instrument your own app, start with [Add replay to an existing application](#add-replay-to-an-existing-application).

## Try it locally

From the repository root, start the stack with Docker Compose:

```sh
docker compose up --build -d --wait
```

1. Open the [order desk](http://localhost:5178/), select **Place order**, and note the confirmation number.
2. Open the [replay dashboard](http://localhost:3310/d/faro-replay-lab/session-replay). Refresh the dashboard after Loki has ingested the recording.
3. Choose the recording and select **Play from start**. You should see the page change from “Ready to order” to the same confirmation number.

The services bind to loopback by default. Set `DEMO_PORT` or `GRAFANA_PORT` to change the host ports. Run `docker compose down` to stop the lab.

## How playback works

```text
Browser (Faro + rrweb) → POST /v1/logs → OpenTelemetry Collector → Loki
                                                                    ↑
                                          Grafana replay panel ─────┘
```

Faro starts rrweb after React mounts so the first full snapshot contains the rendered page. Later events describe DOM changes, input, scrolling, and pointer activity. The demo proxies the browser's same-origin OTLP/HTTP requests through nginx to the collector in LGTM. [Demo instrumentation](demo/main.tsx) · [Proxy configuration](infra/nginx.conf)

Each replay event becomes an OTLP log record with the body `faro.session_recording.event`. Its `event.attributes` map contains the recording ID, sequence number, checkpoint generation, and JSON-encoded rrweb event. Loki exposes those nested fields as structured metadata, including `event_attributes_recording_id`, `event_attributes_seq`, and `event_attributes_event`.

The dashboard query formats each result as a recording ID, sequence number, and event separated by tabs. The panel groups rows by recording, sorts the sequence numbers numerically, discards identical retries, and passes the decoded events to rrweb. It reports gaps, conflicting duplicates, or a missing snapshot when the available rows cannot reconstruct the recording. [Dashboard query](infra/dashboard.json) · [Recording assembly](plugin/recordings.ts)

## Add replay to an existing application

### 1. Install the browser packages

The lab uses Faro 2.15.0 and its experimental OTLP/HTTP transport. These versions produce the recording ID and sequence fields that the panel expects.

```sh
npm install @grafana/faro-web-sdk@2.15.0 @grafana/faro-instrumentation-replay@2.15.0 @grafana/faro-transport-otlp-http@2.15.0
```

### 2. Configure your Faro instance and attach the recorder

In your browser entry point, set an app name and a browser-accessible logs endpoint. The service name in the dashboard query will come from this app name.

```ts
// telemetry.ts — import on the client
import { getWebInstrumentations, initializeFaro } from '@grafana/faro-web-sdk';
import { OtlpHttpTransport } from '@grafana/faro-transport-otlp-http';

export const faro = initializeFaro({
  app: { name: 'checkout-web' },
  instrumentations: getWebInstrumentations(),
  transports: [
    new OtlpHttpTransport({ logsURL: window.location.origin + '/v1/logs' }),
  ],
});
```

If your app already calls `initializeFaro`, edit that call and reuse its instance. Keep your existing instrumentations and session settings. Switching from a top-level Faro `url` to explicit `transports` changes delivery for the whole SDK. If you already export browser traces, configure `tracesURL` on the OTLP transport and route that endpoint too. Move any private backend credentials to the server-side proxy.

For React, mount this component once inside the app root. The effect starts replay after the first render and removes the instrumentation on unmount. In another framework, use the equivalent post-mount and teardown hooks.

```tsx
// SessionReplay.tsx
import { useEffect } from 'react';
import { ReplayInstrumentation } from '@grafana/faro-instrumentation-replay';
import { faro } from './telemetry';

export function SessionReplay() {
  useEffect(() => {
    const replay = new ReplayInstrumentation({ inlineStylesheet: true });
    faro?.instrumentations.add(replay);
    return () => { faro?.instrumentations.remove(replay); };
  }, []);
  return null;
}
```

Use Faro's default text and input masking when starting with real users. Add `class="grafana-block"` to a subtree that should be excluded, such as a payment form (`className` in React). The order demo opts into visible text so its synthetic confirmation number can be checked during playback.

### 3. Route browser logs to Loki

Expose `POST /v1/logs` on your application's origin and proxy it to the collector's OTLP/HTTP listener. For nginx, this is the relevant location block. Replace `collector` with the hostname your proxy uses to reach the collector.

```nginx
location = /v1/logs {
    client_max_body_size 4m;
    proxy_pass http://collector:4318/v1/logs;
}
```

The included LGTM stack already has a logs pipeline. For an existing OpenTelemetry Collector, merge the following components into its configuration and use your Loki address and authentication settings. Loki must accept native OTLP logs and have structured metadata enabled.

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318

exporters:
  otlphttp/loki:
    endpoint: http://loki:3100/otlp

service:
  pipelines:
    logs:
      receivers: [otlp]
      exporters: [otlphttp/loki]
```

### 4. Install the panel and import the dashboard

From **this repository**, build the plugin with Node 22.14 or newer and pnpm 11.25.0:

```sh
pnpm install --frozen-lockfile
pnpm build
```

Copy the contents of `plugin/dist/` into `local-faroreplay-panel/` under your Grafana plugins directory. For a standard Grafana Docker service, merge these settings into its Compose definition, replacing the host path with the absolute path to your build:

```yaml
services:
  grafana:
    volumes:
      - /absolute/path/to/faro-replay-lab/plugin/dist:/var/lib/grafana/plugins/local-faroreplay-panel:ro
    environment:
      GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS: local-faroreplay-panel
```

Append the plugin ID if you already allow other unsigned plugins. Recreate the Grafana service so it picks up the setting and mount. The `grafana/otel-lgtm` image uses `/data/grafana/plugins` as its plugin directory. The lab installs the panel there during its image build. [Dockerfile](Dockerfile)

In a copy of the dashboard JSON, replace the Loki datasource UID `loki` in both the panel and its query target with your datasource UID. Change the query's `service_name="replay-demo"` to `service_name="checkout-web"` or your own app name. Keep the `line_format` stage, including its tab separators. In Grafana, choose **Dashboards → New → Import**, upload the edited file, and open **Session replay**. [Dashboard JSON](infra/dashboard.json)

### 5. Verify your first recording

Interact with the instrumented page. In browser DevTools, check that a request to `/v1/logs` succeeds. In Grafana Explore, select your Loki datasource and run:

```logql
{service_name="checkout-web"} |= "faro.session_recording.event"
```

Expand a row and look for `event_attributes_recording_id`, `event_attributes_seq`, and `event_attributes_event`. At least one event for the recording should contain an rrweb full snapshot (`"type":2`). Open the imported dashboard over the same time range, select that recording, and play it.

If the snapshot falls before your dashboard range, widen the range to include the start. The supplied query returns up to 5,000 rows across all matching recordings. On a busy app, filter by `event_attributes_recording_id` before `line_format` to isolate one recording. If smaller events arrive but the snapshot is missing, check collector and Loki ingestion errors and Loki's per-entry structured metadata size limit.

## Run the tests

```sh
pnpm test
docker compose --profile test run --build --rm e2e
```

The first command runs the recording assembly tests. The Compose command starts the lab and runs Playwright. It places an order, finds that order in Loki through Grafana, and verifies the same confirmation number inside the replay iframe. [Browser test](tests/replay.spec.ts)

## Access the lab over Tailscale

Set `TAILSCALE_IP` in a local `.env` file to the address printed by `tailscale ip -4`. Start the extra listener:

```sh
docker compose -f compose.yaml -f compose.tailscale.yaml up -d tailnet
```

From a device on the tailnet, open `http://<tailscale-ip>:5178/` for the demo and `http://<tailscale-ip>:3310/d/faro-replay-lab/session-replay` for Grafana. Tailnet members with access to port 3310 can view the recordings through the lab's anonymous viewer account. To stop the full stack, run `docker compose -f compose.yaml -f compose.tailscale.yaml down`.

## License

This project's code and documentation are available under the [MIT License](LICENSE).
