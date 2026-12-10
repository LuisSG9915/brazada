import { render } from 'preact';
import './styles.css';
import { App } from './app';
import { startAutoSync } from './db/sync';
import { setUserTz } from './today';

render(<App />, document.getElementById('app')!);
if (!location.pathname.startsWith('/login')) {
  startAutoSync();
  void fetch('/api/me', { credentials: 'include' })
    .then((r) => (r.ok ? r.json() as Promise<{ tz?: string }> : null))
    .then((me) => { if (me?.tz) setUserTz(me.tz); })
    .catch(() => undefined);
}
