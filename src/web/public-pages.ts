/** Páginas que se abren sin sesión: ahí un 401 no manda a /login. */
export const isPublicPage = (pathname: string): boolean => /^\/(login|privacidad|eliminar-cuenta)/.test(pathname);
