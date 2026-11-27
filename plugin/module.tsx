import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanelPlugin, type PanelProps } from '@grafana/data';
import { Replayer } from '@grafana/rrweb';
import type { eventWithTime } from '@grafana/rrweb-types';
import playerStyles from '@grafana/rrweb/dist/style.css?inline';
import { assembleRecordings } from './recordings';

function Player({ events, width }: { events: eventWithTime[]; width: number }) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<Replayer | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const root = host.current!;
    setError('');
    try {
      const instance = new Replayer(events, {
        root, mouseTail: false, showWarning: false
      });
      player.current = instance;
      // Scale the original viewport to fit the panel and preserve recorded coordinates.
      function fit() {
        const viewport = instance.iframe.width || instance.iframe.getAttribute('width');
        const scale = Math.min(1, root.clientWidth / (Number(viewport) || root.clientWidth));
        instance.wrapper.style.transformOrigin = 'top left';
        instance.wrapper.style.transform = 'scale(' + scale + ')';
      }
      instance.on('resize', fit);
      const observer = new ResizeObserver(fit);
      observer.observe(root);
      instance.pause(0);
      fit();
      return () => {
        observer.disconnect();
        instance.destroy();
        player.current = null;
        root.replaceChildren();
      };
    } catch (err) {
      setError(String(err));
      root.replaceChildren();
    }
  }, [events]);
  return <>
    <style>{playerStyles}</style>
    <button onClick={() => player.current?.play(0)}>Play from start</button>
    <button onClick={() => player.current?.pause()}>Pause</button>
    {error && <p role="alert">{error}</p>}
    <div ref={host} style={{ width: Math.max(0, width - 20), overflow: 'hidden', position: 'relative' }}/>
  </>;
}

function ReplayPanel({ data, width, height }: PanelProps) {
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
  if (data.error || result.error) return <p role="alert">{data.error?.message || result.error}</p>;
  const recording = result.recordings.find(item => item.id === selected) ?? result.recordings[0];
  if (!recording) return <p>No recordings in this time range.</p>;
  return <section style={{ height, overflow: 'auto' }}>
    <label>Recording <select aria-label="Recording" value={recording.id} onChange={e => select(e.target.value)}>
      {result.recordings.map(item => <option key={item.id}>{item.id}</option>)}
    </select></label>{' '}
    {recording.error ? <p role="alert">{recording.error}</p> : <Player events={recording.events} width={width}/>}
  </section>;
}

export const plugin = new PanelPlugin(ReplayPanel);
