// Pone el tema antes del primer pintado (sin destello claro en modo oscuro). Va como archivo y no en línea
// porque la CSP es script-src 'self'. Misma clave y colores que src/web/theme.ts, que luego toma el control.
(function () {
  var pref = null;
  try { pref = localStorage.getItem('brazada.theme'); } catch (e) { /* sin almacenamiento */ }
  var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  var theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#1d1b18' : '#f7f3eb');
  document.querySelector('meta[name="color-scheme"]').setAttribute('content', theme);
})();
