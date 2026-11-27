import { test, expect } from '@playwright/test';

const demoUrl = process.env.DEMO_URL ?? 'http://demo/';
const grafanaUrl = process.env.GRAFANA_URL ?? 'http://lgtm:3000';

interface Attribute {
  key: string;
  value: { stringValue?: string; kvlistValue?: { values: Attribute[] } };
}
interface LogRecord {
  body?: { stringValue?: string };
  attributes?: Attribute[];
}

test('rebuilds this order in Grafana from recorded OTLP logs in Loki', async ({ browser, page }) => {
  test.setTimeout(150_000);
  const recordings = new Map<string, string[]>();
  // Observe successful real requests without intercepting or replacing them.
  page.on('response', response => {
    if (!response.url().endsWith('/v1/logs') || !response.ok()) return;
    const payload = response.request().postDataJSON();
    for (const resource of payload.resourceLogs ?? []) {
      for (const scope of resource.scopeLogs) {
        for (const log of scope.logRecords as LogRecord[]) {
          if (log.body?.stringValue !== 'faro.session_recording.event') continue;
          const pairs = log.attributes?.find(a => a.key === 'event.attributes')?.value.kvlistValue?.values ?? [];
          const id = pairs.find(a => a.key === 'recording_id')?.value.stringValue;
          const event = pairs.find(a => a.key === 'event')?.value.stringValue;
          if (!id || !event) continue;
          const rows = recordings.get(id) ?? [];
          rows.push(event);
          recordings.set(id, rows);
        }
      }
    }
  });
  await page.goto(demoUrl);
  await expect.poll(() => [...recordings.values()].flat().some(row => JSON.parse(row).type === 2),
    { timeout: 30_000, message: 'Full snapshot accepted by the OTLP receiver' }).toBe(true);
  await page.getByRole('button', { name: 'Place order' }).click();
  const ticket = await page.locator('output').getAttribute('data-ticket');
  expect(ticket).toMatch(/^[0-9a-f]{8}$/);
  function recordingForTicket() {
    return [...recordings].find(([, rows]) => rows.some(row => row.includes(ticket!)))?.[0];
  }
  await expect.poll(recordingForTicket, { timeout: 30_000 }).toBeTruthy();
  const id = recordingForTicket()!;

  const viewer = await browser.newPage({ locale: 'en-US' });
  await viewer.goto(grafanaUrl + '/d/faro-replay-lab/session-replay');
  // Re-query until Loki returns this run's mutation, before testing the player.
  await expect(async () => {
    const result = await viewer.request.get(grafanaUrl + '/api/datasources/proxy/uid/loki/loki/api/v1/query_range', {
      params: { query: '{service_name="replay-demo"} | event_attributes_recording_id="' + id +
        '" | event_attributes_event=~".*' + ticket + '.*"', since: '5m', limit: '1' }
    });
    expect(result.ok()).toBe(true);
    expect((await result.json()).data.result.length).toBeGreaterThan(0);
  }).toPass({ timeout: 45_000, intervals: [1000, 2000] });
  await viewer.reload();
  const picker = viewer.getByRole('combobox', { name: 'Recording', exact: true });
  await picker.click({ timeout: 15_000 });
  await picker.fill(id);
  await viewer.getByRole('option').filter({ hasText: id }).click();
  const replayedOrder = viewer.frameLocator('.replayer-wrapper iframe').locator('output');
  await expect(replayedOrder).toHaveText('Ready to order');
  await viewer.getByRole('button', { name: 'Play from start' }).click();
  await expect(replayedOrder).toHaveAttribute('data-ticket', ticket!, { timeout: 30_000 });
  await expect(replayedOrder).toContainText('Order confirmed');
  await viewer.close();
});
