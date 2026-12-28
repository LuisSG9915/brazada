import { isPublicPage } from './public-pages';
import { render } from 'preact';
import './styles.css';
import { App, initSession } from './app';
import { initTheme } from './theme';
import { installClientErrorReporting } from './client-errors';
import { requestPersistentStorage } from './storage-persist';

initTheme();
installClientErrorReporting();
void requestPersistentStorage();

render(<App />, document.getElementById('app')!);
if (!isPublicPage(location.pathname)) {
  void initSession();
}
