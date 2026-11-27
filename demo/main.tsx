import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getWebInstrumentations, initializeFaro } from '@grafana/faro-web-sdk';
import { ReplayInstrumentation } from '@grafana/faro-instrumentation-replay';
import { OtlpHttpTransport } from '@grafana/faro-transport-otlp-http';
import './style.css';

const faro = initializeFaro({
  app: { name: 'replay-demo' },
  instrumentations: getWebInstrumentations(),
  transports: [new OtlpHttpTransport({ logsURL: location.origin + '/v1/logs' })],
});

function OrderDesk() {
  const [ticket, setTicket] = useState('');
  useEffect(() => {
    // Start after React commits so the first full snapshot includes the order desk.
    const replay = new ReplayInstrumentation({ maskTextSelector: '.private', inlineStylesheet: true });
    faro?.instrumentations.add(replay);
    return () => { faro?.instrumentations.remove(replay); };
  }, []);
  return <main><header>Order desk</header><article>
    <h1>Margherita</h1><p>Tomato, fresh mozzarella and basil.</p>
    <button onClick={() => setTicket(crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0'))}>Place order</button>
    <output data-ticket={ticket}>{ticket ? 'Order confirmed · ' + ticket : 'Ready to order'}</output>
  </article></main>;
}
createRoot(document.getElementById('root')!).render(<OrderDesk />);
