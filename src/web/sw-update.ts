export type SwUpdateDeps = {
  sw?: ServiceWorkerContainer;
  reload?: () => void;
};

/**
 * Registra `/sw.js` y notifica cuando hay una nueva versión lista para activarse.
 * Al activarse el nuevo controller, recarga la página una sola vez.
 */
export async function watchSwUpdates(
  onWaiting: (activate: () => void) => void,
  deps: SwUpdateDeps = {},
): Promise<() => void> {
  const sw = deps.sw ?? (typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined);
  const reload = deps.reload ?? (() => location.reload());
  if (!sw) return () => {};

  let reloading = false;
  let disposed = false;
  const onControllerChange = () => {
    if (reloading) return;
    reloading = true;
    reload();
  };
  sw.addEventListener('controllerchange', onControllerChange);

  const reg = await sw.register('/sw.js', { type: 'module' });
  if (disposed) {
    sw.removeEventListener('controllerchange', onControllerChange);
    return () => {};
  }

  const notify = (worker: ServiceWorker | null) => {
    if (!worker || !sw.controller) return;
    onWaiting(() => worker.postMessage('SKIP_WAITING'));
  };

  if (reg.waiting) notify(reg.waiting);

  const onUpdateFound = () => {
    const installing = reg.installing;
    if (!installing) return;
    const onState = () => {
      if (installing.state === 'installed') notify(installing);
    };
    installing.addEventListener('statechange', onState);
  };
  reg.addEventListener('updatefound', onUpdateFound);

  const onVis = () => {
    if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

  return () => {
    disposed = true;
    sw.removeEventListener('controllerchange', onControllerChange);
    reg.removeEventListener('updatefound', onUpdateFound);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
  };
}
