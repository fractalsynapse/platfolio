import { useEffect, useState } from 'react';
import { ProductExample, type ProductScene } from './ProductExample.tsx';

interface Step { label: string; caption: string; scene: ProductScene }

export function Walkthrough({ steps }: { steps: readonly [Step, ...Step[]] }) {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const step = steps[active] ?? steps[0];

  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!playing) return;
    const interval = window.setInterval(() => {
      setActive((current) => (current + 1) % steps.length);
    }, 5200);
    return () => window.clearInterval(interval);
  }, [playing, steps.length]);

  return (
    <section className="example-frame" aria-label="Marketplace walkthrough">
      <ProductExample scene={step.scene} />
      <div className="example-controls">
        {steps.map(({ label }, position) => (
          <button key={label} type="button" disabled={!ready} aria-pressed={active === position} onClick={() => {
            setPlaying(false);
            setActive(position);
          }}>{label}</button>
        ))}
        <button type="button" disabled={!ready} onClick={() => setPlaying(!playing)}>{playing ? 'Pause walkthrough' : 'Play walkthrough'}</button>
      </div>
      <p className="example-caption">{step.caption}</p>
    </section>
  );
}
