import { render } from 'preact';
import './styles.css';
import { App, initSession } from './app';

render(<App />, document.getElementById('app')!);
if (!/^\/(login|privacidad)/.test(location.pathname)) {
  void initSession();
}
