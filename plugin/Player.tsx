import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Stack, Text, useTheme2 } from '@grafana/ui';
import { Replayer } from '@grafana/rrweb';
import type { eventWithTime } from '@grafana/rrweb-types';
import playerStyles from '@grafana/rrweb/dist/style.css?inline';

function formatTime(milliseconds: number, subsecond: boolean) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  const clock = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  return subsecond ? clock + '.' + Math.floor(milliseconds % 1000 / 100) : clock;
}

export function Player({ events }: { events: eventWithTime[] }) {
  const theme = useTheme2();
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<Replayer | null>(null);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const duration = events[events.length - 1].timestamp - events[0].timestamp;

  useEffect(() => {
    const root = host.current!;
    setPlaying(false);
    setElapsed(0);
    setError('');
    let instance: Replayer | undefined;
    let observer: ResizeObserver | undefined;
    try {
      const replay = new Replayer(events, { root, mouseTail: false, showWarning: false });
      instance = replay;
      player.current = replay;
      function fit() {
        const width = Number(replay.iframe.width);
        const height = Number(replay.iframe.height);
        if (!width || !height) return;
        root.style.aspectRatio = width + ' / ' + height;
        const scale = Math.min(1, root.clientWidth / width, root.clientHeight / height);
        Object.assign(replay.wrapper.style, {
          position: 'absolute', top: '50%', left: '50%', width: width + 'px', height: height + 'px',
          transform: 'translate(-50%, -50%) scale(' + scale + ')',
        });
      }
      replay.on('resize', fit);
      replay.on('finish', () => {
        setPlaying(false);
        setElapsed(duration);
      });
      observer = new ResizeObserver(fit);
      observer.observe(root);
      replay.pause(0);
      fit();
    } catch (err) {
      setError(String(err));
    }
    return () => {
      observer?.disconnect();
      instance?.destroy();
      player.current = null;
      root.replaceChildren();
    };
  }, [events, duration]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setElapsed(Math.min(duration, player.current?.getCurrentTime() ?? 0));
    }, 250);
    return () => window.clearInterval(timer);
  }, [playing, duration]);

  function play(offset: number) {
    setElapsed(offset);
    setPlaying(true);
    player.current?.play(offset);
  }

  function pause() {
    player.current?.pause();
    setElapsed(Math.min(duration, player.current?.getCurrentTime() ?? 0));
    setPlaying(false);
  }

  return <>
    <style>{playerStyles}</style>
    {error && <Alert severity="error" title="Could not play recording">{error}</Alert>}
    <Stack alignItems="center" gap={1} wrap="wrap">
      <Button icon="play" size="sm" variant="primary" disabled={!!error} onClick={() => play(0)}>Play from start</Button>
      {playing || elapsed === 0 || elapsed >= duration
        ? <Button icon="pause" size="sm" variant="secondary" disabled={!playing} onClick={pause}>Pause</Button>
        : <Button icon="play" size="sm" variant="secondary" onClick={() => play(elapsed)}>Resume</Button>}
      <span style={{ marginInlineStart: theme.spacing(1), fontVariantNumeric: 'tabular-nums' }} aria-label="Playback time">
        <Text color="secondary" variant="bodySmall">{formatTime(elapsed, duration < 1000)} / {formatTime(duration, duration < 1000)}</Text>
      </span>
    </Stack>
    <div ref={host} style={{
      flex: '0 1 auto', aspectRatio: '16 / 9', minHeight: theme.spacing(8), position: 'relative', overflow: 'hidden',
      background: theme.colors.background.canvas, border: '1px solid ' + theme.colors.border.weak,
      borderRadius: theme.shape.radius.default,
    }} />
  </>;
}
