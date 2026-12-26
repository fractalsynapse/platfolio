export type LineIconName = 'person' | 'email' | 'password' | 'identity' | 'bell' | 'feedback' | 'workspace' | 'activity' | 'settings'
  | 'apps' | 'marketplace' | 'publish' | 'backup';

const artwork: Record<LineIconName, React.ReactNode> = {
  person: <><circle cx="12" cy="6" r="3.5" /><path d="M5 21v-2a7 7 0 0 1 14 0v2Z" /></>,
  email: <><rect x="3" y="6" width="18" height="12" rx="1" /><path d="m4 7 8 6 8-6" /></>,
  password: <><circle cx="8.2" cy="10.2" r="4.2" /><path d="m11.4 13.4 2.4 2.4 4.7-4.7m-1.7 1.7 1.6 1.6" /></>,
  identity: <path d="M5 12h14M9 8l-4 4 4 4m6-8 4 4-4 4" />,
  bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0" />,
  feedback: <path d="M20 14a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2ZM8 8h8m-8 4h5" />,
  workspace: <><rect x="3" y="3" width="18" height="18" rx="1" /><path d="M4 8h16M7 12h10m-10 4h10" /></>,
  activity: <><path d="M3 12a9 9 0 1 1 3 6.7M3 7v5h5m4-5v5l3 2" /></>,
  apps: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>,
  marketplace: <path d="m12 3 9 9-9 9-9-9Z" />,
  publish: <path d="M12 20V4m-5 5 5-5 5 5" />,
  backup: <path d="M5 11a7 7 0 1 1 5 8m-5-8V5m0 6h6" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="m10 3-.6 3.1-2 .9-2.6-1.7L2.8 8.7l2.5 2v2.6l-2.5 2 2 3.4L7.4 17l2 .9.6 3.1h4l.6-3.1 2-.9 2.6 1.7 2-3.4-2.5-2v-2.6l2.5-2-2-3.4L16.6 7l-2-.9L14 3Z" /></>,
};

export default function LineIcon({ name, size = 18 }: { name: LineIconName; size?: number }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{artwork[name]}</svg>;
}
