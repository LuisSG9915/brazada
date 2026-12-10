import { render } from 'preact';
import './styles.css';
import { App } from './app';
import { startAutoSync } from './db/sync';

render(<App />, document.getElementById('app')!);
if (!location.pathname.startsWith('/login')) startAutoSync();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js', { type: 'module' });
}
