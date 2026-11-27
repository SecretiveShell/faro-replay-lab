import type { eventWithTime } from '@grafana/rrweb-types';

export interface Recording {
  id: string;
  events: eventWithTime[];
  error?: string;
}

// The provisioned Loki query emits tab-separated id, sequence and serialized event.
// JSON.stringify escapes literal tabs in recorded text.
export function assembleRecordings(lines: string[]): Recording[] {
  const groups = new Map<string, Map<number, string>>();
  const conflicts = new Set<string>();
  for (const line of lines) {
    const [id, rawSequence, json] = line.split('\t');
    if (!id || !/^\d+$/.test(rawSequence) || !json) {
      throw new Error('Unexpected Loki row. Use the replay dashboard query.');
    }
    const sequence = Number(rawSequence);
    const rows = groups.get(id) ?? new Map<number, string>();
    if (rows.has(sequence) && rows.get(sequence) !== json) conflicts.add(id);
    rows.set(sequence, json);
    groups.set(id, rows);
  }

  return Array.from(groups, ([id, rows]) => {
    const events: eventWithTime[] = [];
    try {
      if (conflicts.has(id)) throw new Error('Conflicting records at the same sequence.');
      let previous: number | undefined;
      for (const [seq, json] of [...rows].sort(([a], [b]) => a - b)) {
        if (previous !== undefined && seq !== previous + 1) throw new Error('Missing replay events.');
        const event = JSON.parse(json);
        if (!Number.isFinite(event?.timestamp) || !Number.isInteger(event.type) || !event.data) {
          throw new Error('Invalid rrweb event.');
        }
        events.push(event);
        previous = seq;
      }
      const snapshot = events.findIndex(event => event.type === 2);
      if (snapshot === -1) throw new Error('Missing full DOM snapshot. Widen the time range.');
      // A query can start midway through a page. Begin at a usable checkpoint.
      const start = snapshot > 0 && events[snapshot - 1].type === 4 ? snapshot - 1 : snapshot;
      if (events.length - start < 2) throw new Error('Waiting for more replay events.');
      return { id, events: events.slice(start) };
    } catch (error) {
      return { id, events: [], error: error instanceof Error ? error.message : 'Invalid recording.' };
    }
  });
}
