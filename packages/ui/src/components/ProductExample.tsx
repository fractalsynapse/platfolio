export interface ProductScene {
  scope: string;
  place?: string;
  title: string;
  description: string;
  navigation?: { entries: string[]; current: string };
  rows: { label: string; description: string; state?: string; tone?: 'success' | 'attention' }[];
  evidence?: { label: string; description: string; items?: string[] };
  action?: string;
  code?: string;
}

export function ProductExample({ scene }: { scene: ProductScene }) {
  return (
    <div className="product-example">
      <div className="example-top">
        <span>{scene.scope}</span>
        {scene.place && <span>{scene.place}</span>}
      </div>
      <div className="example-content">
        {scene.navigation && <ul className="example-navigation">
          {scene.navigation.entries.map((entry) => <li key={entry} data-current={entry === scene.navigation?.current}>{entry}</li>)}
        </ul>}
        {scene.code && <pre className="example-code"><code>{scene.code}</code></pre>}
        <div className="example-main">
          <h3>{scene.title}</h3>
          <p>{scene.description}</p>
          <div className={scene.evidence ? 'example-with-evidence' : undefined}>
            <div className="example-rows">
              {scene.rows.map((row) => <div className="example-row" key={row.label}>
                <div><strong>{row.label}</strong><p>{row.description}</p></div>
                {row.state && <span className={`example-state ${row.tone ?? ''}`}>{row.state}</span>}
              </div>)}
            </div>
            {scene.evidence && <aside className="example-evidence">
              <strong>{scene.evidence.label}</strong>
              <p>{scene.evidence.description}</p>
              {scene.evidence.items?.length && <ul>{scene.evidence.items.map((item) => <li key={item}>{item}</li>)}</ul>}
            </aside>}
          </div>
          {scene.action && <span className="example-action">{scene.action} <span aria-hidden="true">→</span></span>}
        </div>
      </div>
    </div>
  );
}
