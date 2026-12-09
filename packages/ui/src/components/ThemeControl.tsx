import { useEffect, useRef, useState } from 'react';

const choices = ['System', 'Light', 'Dark'] as const;
type Choice = (typeof choices)[number];

function rememberBrowserTheme(theme: string) {
  document.cookie = 'platfolio.theme=' + theme + '; Path=/; Max-Age=31536000; SameSite=Lax' +
    (location.protocol === 'https:' ? '; Secure' : '');
}

export function ThemeControl() {
  const [choice, setChoice] = useState<Choice>('System');
  const [ready, setReady] = useState(false);
  const detail = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const active = document.documentElement.dataset.theme;
    if (active === 'dark' || active === 'light') setChoice(active === 'dark' ? 'Dark' : 'Light');
    rememberBrowserTheme(active === 'dark' || active === 'light' ? active : 'system');
    setReady(true);
  }, []);

  function select(next: Choice) {
    const theme = next.toLowerCase();
    if (next === 'System') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('platfolio.theme', theme); } catch { /* The current page can still use the setting. */ }
    rememberBrowserTheme(theme);
    setChoice(next);
    if (detail.current) {
      detail.current.open = false;
      detail.current.querySelector('summary')?.focus();
    }
  }

  return (
    <details className="theme-control" ref={detail} onKeyDown={(event) => {
      if (event.key !== 'Escape' || !detail.current?.open) return;
      detail.current.open = false;
      detail.current.querySelector('summary')?.focus();
    }}>
      <summary aria-label="Theme" title="Theme"><span className="theme-icon" aria-hidden="true" /></summary>
      <div className="menu-panel" aria-label="Appearance">
        {choices.map((option) => <button key={option} type="button" disabled={!ready} aria-pressed={choice === option} onClick={() => select(option)}>{option}</button>)}
      </div>
    </details>
  );
}
