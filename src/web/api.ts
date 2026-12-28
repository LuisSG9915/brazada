import { isPublicPage } from './public-pages';

/** fetch a la API con cookie de sesión; en 401 manda a /login. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
  });
  if (res.status === 401 && !isPublicPage(location.pathname)) {
    if (typeof location.replace === 'function') location.replace('/login');
    else location.assign?.('/login');
  }
  return res;
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok)
    throw Object.assign(new Error(`api ${res.status}`), {
      status: res.status,
      body: await res.json().catch(() => null),
    });
  return res.json() as Promise<T>;
}
