import { render } from 'preact';
import './styles.css';
import { App } from './app';
import { startAutoSync } from './db/sync';
import { setUserTz } from './today';
import { autoSyncHealthConnect } from './health-connect';

render(<App />, document.getElementById('app')!);
if (!/^\/(login|privacidad)/.test(location.pathname)) {
  startAutoSync();
  void fetch('/api/me', { credentials: 'include' })
    .then((r) => (r.ok ? r.json() as Promise<{ tz?: string }> : null))
    .then((me) => { if (me?.tz) setUserTz(me.tz); return autoSyncHealthConnect(me?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone); })
    .catch(() => undefined);
}
