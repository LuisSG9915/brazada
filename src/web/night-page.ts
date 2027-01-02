import { useEffect } from 'preact/hooks';
import { applyTheme } from './theme';

/** Las pantallas de noche oscurecen la página entera, también con el tema claro. */
export function useNightPage(): void {
  useEffect(() => {
    document.documentElement.classList.add('night-page');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#17120f');
    return () => {
      document.documentElement.classList.remove('night-page');
      applyTheme();
    };
  }, []);
}
