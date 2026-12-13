import { useEffect, useState } from 'preact/hooks';
import { ErrorBoundary, LocationProvider, Router, Route, lazy, useLocation, useRoute } from 'preact-iso';
import { Hoy } from './screens/Hoy';
import { Login } from './screens/Login';
import { TabBar } from './components/TabBar';
import { watchSwUpdates } from './sw-update';
import { queryDate, setUserTz } from './today';
import { AUTH_EXPIRED_EVENT, startAutoSync, stopAutoSync } from './db/sync';
import { autoSyncHealthConnect } from './health-connect';

const Perfil = lazy(() => import('./screens/Perfil').then((m) => m.Perfil));
const NuevaComida = lazy(() => import('./screens/NuevaComida').then((m) => m.NuevaComida));
const NuevoEntreno = lazy(() => import('./screens/NuevoEntreno').then((m) => m.NuevoEntreno));
const SugerenciaEntreno = lazy(() => import('./screens/SugerenciaEntreno').then((m) => m.SugerenciaEntreno));
const ReproductorRutina = lazy(() => import('./screens/ReproductorRutina').then((m) => m.ReproductorRutina));
const CheckIn = lazy(() => import('./screens/CheckIn').then((m) => m.CheckIn));
const Bienvenida = lazy(() => import('./screens/Bienvenida').then((m) => m.Bienvenida));
const BienvenidaSemana = lazy(() => import('./screens/BienvenidaSemana').then((m) => m.BienvenidaSemana));
const RevisarAlimentos = lazy(() => import('./screens/RevisarAlimentos').then((m) => m.RevisarAlimentos));
const Progreso = lazy(() => import('./screens/Progreso').then((m) => m.Progreso));
const CerrarDia = lazy(() => import('./screens/CerrarDia').then((m) => m.CerrarDia));
const Revision = lazy(() => import('./screens/Revision').then((m) => m.Revision));
const PruebaCSS = lazy(() => import('./screens/PruebaCSS').then((m) => m.PruebaCSS));
const Hallazgos = lazy(() => import('./screens/Hallazgos').then((m) => m.Hallazgos));
const Privacidad = lazy(() => import('./screens/Privacidad').then((m) => m.Privacidad));
const Sueno = lazy(() => import('./screens/Sueno').then((m) => m.Sueno));
const Compartir = lazy(() => import('./screens/Compartir').then((m) => m.Compartir));

let sessionStarted = false;

/** Inicializa auto-sync, zona horaria y Health Connect una sola vez por sesión. */
export function initSession(): Promise<void> {
  if (sessionStarted) return Promise.resolve();
  sessionStarted = true;
  startAutoSync();
  return fetch('/api/me', { credentials: 'include' })
    .then((r) => (r.ok ? (r.json() as Promise<{ tz?: string }>) : null))
    .then((me) => {
      if (!me) return;
      if (me.tz) setUserTz(me.tz);
      return autoSyncHealthConnect(me.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
    })
    .catch(() => undefined);
}

/** Resetea la sesión activa (p. ej. al cerrar sesión o expirar cookie) para permitir un nuevo initSession(). */
export function resetSession(): void {
  sessionStarted = false;
  stopAutoSync();
}

const backUrl = () => {
  const d = queryDate();
  return d ? `/?date=${d}` : '/';
};

function LoginRoute() {
  const { route } = useLocation();
  return <Login onDone={() => { void initSession(); route('/', true); }} />;
}

function PerfilRoute() {
  return <Perfil onLogout={() => { resetSession(); location.assign('/login'); }} />;
}

function NuevaComidaRoute() {
  const { route } = useLocation();
  return <NuevaComida onDone={() => route(backUrl())} />;
}

function EditarComidaRoute(props: { id?: string }) {
  const { route } = useLocation();
  const { params } = useRoute();
  return <NuevaComida editId={props.id ?? params.id} onDone={() => route(backUrl())} />;
}

function NuevoEntrenoRoute() {
  const { route } = useLocation();
  return <NuevoEntreno onDone={() => route(backUrl())} />;
}

function SugerenciaEntrenoRoute() {
  const { route } = useLocation();
  return <SugerenciaEntreno onUseDraft={(href) => route(href)} />;
}

function ReproductorRutinaRoute() {
  const { route } = useLocation();
  return <ReproductorRutina onDone={() => route(backUrl())} />;
}

function CheckInRoute() {
  const { route } = useLocation();
  return <CheckIn onDone={() => route(backUrl())} />;
}

function BienvenidaRoute() {
  const { route } = useLocation();
  return <Bienvenida onDone={() => route('/', true)} onWeek={() => route('/bienvenida/semana')} />;
}

function BienvenidaSemanaRoute() {
  const { route } = useLocation();
  return <BienvenidaSemana onDone={() => route('/', true)} />;
}

function CerrarDiaRoute() {
  const { route } = useLocation();
  return <CerrarDia onDone={() => route(backUrl())} />;
}

function CompartirRoute() {
  const { route } = useLocation();
  return <Compartir onDone={() => route('/', true)} />;
}

function NotFound() {
  return <main><h1>No encontramos esa pantalla</h1><p><a href="/">Volver a hoy</a></p></main>;
}

export function App() {
  const [activateSw, setActivateSw] = useState<(() => void) | null>(null);

  useEffect(() => {
    const onExpired = () => resetSession();
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let cleanup: (() => void) | undefined;
    void watchSwUpdates((fn) => setActivateSw(() => fn)).then((c) => { cleanup = c; }).catch(() => undefined);
    return () => cleanup?.();
  }, []);

  return (
    <LocationProvider>
      {activateSw && (
        <div class="banner sw-banner" role="status">
          <span>Hay una versión nueva de Brazada.</span>
          <button type="button" class="btn primary" onClick={() => activateSw()}>Actualizar</button>
        </div>
      )}
      <ErrorBoundary>
        <Router>
          <Route path="/" component={Hoy} />
          <Route path="/login" component={LoginRoute} />
          <Route path="/privacidad" component={Privacidad} />
          <Route path="/perfil" component={PerfilRoute} />
          <Route path="/comida/nueva" component={NuevaComidaRoute} />
          <Route path="/comida/editar/:id" component={EditarComidaRoute} />
          <Route path="/entreno/nuevo" component={NuevoEntrenoRoute} />
          <Route path="/entreno/sugerido" component={SugerenciaEntrenoRoute} />
          <Route path="/entreno/guiado" component={ReproductorRutinaRoute} />
          <Route path="/checkin" component={CheckInRoute} />
          <Route path="/bienvenida" component={BienvenidaRoute} />
          <Route path="/bienvenida/semana" component={BienvenidaSemanaRoute} />
          <Route path="/progreso" component={Progreso} />
          <Route path="/cerrar-dia" component={CerrarDiaRoute} />
          <Route path="/revision" component={Revision} />
          <Route path="/prueba-css" component={PruebaCSS} />
          <Route path="/hallazgos" component={Hallazgos} />
          <Route path="/sueno" component={Sueno} />
          <Route path="/revisar" component={RevisarAlimentos} />
          <Route path="/compartir" component={CompartirRoute} />
          <Route default component={NotFound} />
        </Router>
      </ErrorBoundary>
      <TabBar />
    </LocationProvider>
  );
}
