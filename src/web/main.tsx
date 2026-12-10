import { render } from 'preact';
import './styles.css';
import { App } from './app';
import { startAutoSync } from './db/sync';

render(<App />, document.getElementById('app')!);
if (!location.pathname.startsWith('/login')) startAutoSync();
