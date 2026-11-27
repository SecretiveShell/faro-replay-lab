import React, { useId, useMemo, useState } from 'react';
import { dateTimeFormat, LoadingState, PanelPlugin, type PanelProps } from '@grafana/data';
import { Alert, Combobox, Icon, Label, Spinner, Stack, Text, useTheme2 } from '@grafana/ui';
import { Player } from './Player';
import { assembleRecordings } from './recordings';

function ReplayPanel({ data, height, timeZone }: PanelProps) {
  const theme = useTheme2();
  const inputId = useId();
  const [selected, select] = useState('');
  const result = useMemo(() => {
    const lines: string[] = [];
    for (const frame of data.series) {
      const field = frame.fields.find(field => field.name.toLowerCase() === 'line');
      if (field) lines.push(...Array.from(field.values, String));
    }
    try { return { recordings: assembleRecordings(lines) }; }
    catch (err) { return { error: String(err), recordings: [] }; }
  }, [data.series]);

  if (data.error || result.error) {
    return <Alert severity="error" title="Could not load recordings">{data.error?.message || result.error}</Alert>;
  }
  const recording = result.recordings.find(item => item.id === selected) ?? result.recordings[0];
  if (!recording) {
    const loading = data.state === LoadingState.Loading;
    return <div style={{ height, display: 'grid', placeItems: 'center' }}>
      <Stack direction="column" alignItems="center" gap={1}>
        {loading ? <Spinner /> : <Icon name="history" size="xl" />}
        <Text color="secondary">{loading ? 'Loading recordings…' : 'No recordings in this time range.'}</Text>
      </Stack>
    </div>;
  }

  const options = result.recordings.map(({ id, events }) => ({
    value: id, label: id,
    description: events.length ? dateTimeFormat(events[0].timestamp, { timeZone }) : undefined,
  }));
  return <section aria-label="Session replay" style={{
    height, display: 'flex', flexDirection: 'column', gap: theme.spacing(1.5),
    overflow: 'auto', padding: theme.spacing(0.5), boxSizing: 'border-box',
  }}>
    <Stack gap={1} alignItems="center" wrap="wrap">
      <Label htmlFor={inputId} style={{ margin: 0 }}>Recording</Label>
      <div style={{ width: theme.spacing(28), maxWidth: '100%' }}>
        <Combobox id={inputId} options={options} value={recording.id} onChange={option => select(option.value)} />
      </div>
      {recording.events.length > 0 && <Text color="secondary" variant="bodySmall">
        {dateTimeFormat(recording.events[0].timestamp, { timeZone })}
      </Text>}
    </Stack>
    {recording.error
      ? <Alert severity="warning" title="Incomplete recording">{recording.error}</Alert>
      : <Player events={recording.events} />}
  </section>;
}

export const plugin = new PanelPlugin(ReplayPanel);
