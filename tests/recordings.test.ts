import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleRecordings } from '../plugin/recordings.ts';

function row(id: string, seq: number, type: number) {
  return [id, seq, JSON.stringify({ type, timestamp: 1000 + seq, data: {} })].join('\t');
}
test('orders numerically, deduplicates retries, and isolates recordings', () => {
  const rows = [row('a', 11, 3), row('b', 0, 2), row('a', 9, 4), row('a', 10, 2), row('a', 10, 2)];
  const [a, b] = assembleRecordings(rows);
  assert.deepEqual(a.events.map(event => event.type), [4, 2, 3]);
  assert.equal(b.id, 'b');
  assert.match(b.error!, /Waiting/);
});
test('rejects gaps, conflicting duplicates, and segments with no snapshot', () => {
  assert.match(assembleRecordings([row('a', 0, 2), row('a', 2, 3)])[0].error!, /Missing replay/);
  assert.match(assembleRecordings([row('a', 0, 2), row('a', 0, 3)])[0].error!, /Conflicting/);
  assert.match(assembleRecordings([row('a', 1, 3)])[0].error!, /full DOM snapshot/);
});
test('rejects malformed query rows and isolates invalid JSON', () => {
  assert.throws(() => assembleRecordings(['bad row']), /Unexpected Loki row/);
  assert.ok(assembleRecordings(['a\t0\t{'])[0].error);
});
