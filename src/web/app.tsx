import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ErrorBoundary, LocationProvider, Router, Route, lazy, useLocation, useRoute } from 'preact-iso';
import { Hoy } from './screens/Hoy';
import { TabBar } from './components/TabBar';
import { QuickLog } from './components/QuickLog';
import { useActionToast } from './components/ActionToast';
import { watchSwUpdates } from './sw-update';
import { uxReturn } from './ux';
import { getUserTz, queryDate, setUserTz, todayLocal } from './today';
import { deviceTz, deviceTzChanged, reconcileTz, type Me } from './device-tz';
import { claimAccount } from './db/account';
import { AUTH_EXPIRED_EVENT, startAutoSync, stopAutoSync, syncNow } from './db/sync';
import { autoSyncHealthConnect } from './health-connect';
import { installNativeShare } from './share-intent';
import { installReminderTapHandler } from './local-reminders';
import { installWidgetRefresh } from './widget-refresh';
import { forgetExerciseListOutside } from './exercise-list-memory';
import { installBackCoordinator, navigateBack, parentRouteFor, useBackHandler } from './back';
import { useDialogFocus, useRouteAnnouncer } from './a11y';
import { ScreenErrorBoundary } from './components/ScreenErrorBoundary';
import { loadScreen } from './load-screen';

const lazyScreen = <P,>(load: () => Promise<ComponentType<P>>) => lazy(loadScreen(load));

const Login = lazyScreen(() => import('./screens/Login').then((m) => m.Login));
const Perfil = lazyScreen(() => import('./screens/Perfil').then((m) => m.Perfil));
const NuevaComida = lazyScreen(() => import('./screens/NuevaComida').then((m) => m.NuevaComida));
const NuevoEntreno = lazyScreen(() => import('./screens/NuevoEntreno').then((m) => m.NuevoEntreno));
const Ejercicio = lazyScreen(() => import('./screens/Ejercicio').then((m) => m.Ejercicio));
const SesionEntreno = lazyScreen(() => import('./screens/SesionEntreno').then((m) => m.SesionEntreno));
const FichaEjercicio = lazyScreen(() => import('./screens/FichaEjercicio').then((m) => m.FichaEjercicio));
const EditarEntreno = lazyScreen(() => import('./screens/EditarEntreno').then((m) => m.EditarEntreno));
const Rutina = lazyScreen(() => import('./screens/Rutina').then((m) => m.Rutina));
const HistorialEntrenos = lazyScreen(() => import('./screens/HistorialEntrenos').then((m) => m.HistorialEntrenos));
const ReproductorRutina = lazyScreen(() => import('./screens/ReproductorRutina').then((m) => m.ReproductorRutina));
const CheckIn = lazyScreen(() => import('./screens/CheckIn').then((m) => m.CheckIn));
const Bienvenida = lazyScreen(() => import('./screens/Bienvenida').then((m) => m.Bienvenida));
const BienvenidaSemana = lazyScreen(() => import('./screens/BienvenidaSemana').then((m) => m.BienvenidaSemana));
const RevisarAlimentos = lazyScreen(() => import('./screens/RevisarAlimentos').then((m) => m.RevisarAlimentos));
const Progreso = lazyScreen(() => import('./screens/Progreso').then((m) => m.Progreso));
const Musculatura = lazyScreen(() => import('./screens/Musculatura').then((m) => m.Musculatura));
const Postales = lazyScreen(() => import('./components/Postcards').then((m) => m.PostcardsAlbum));
const CerrarDia = lazyScreen(() => import('./screens/CerrarDia').then((m) => m.CerrarDia));
const Revision = lazyScreen(() => import('./screens/Revision').then((m) => m.Revision));
const PruebaCSS = lazyScreen(() => import('./screens/PruebaCSS').then((m) => m.PruebaCSS));
const Hallazgos = lazyScreen(() => import('./screens/Hallazgos').then((m) => m.Hallazgos));
const Privacidad = lazyScreen(() => import('./screens/Privacidad').then((m) => m.Privacidad));
const EliminarCuenta = lazyScreen(() => import('./screens/EliminarCuenta').then((m) => m.EliminarCuenta));
const Consentimiento = lazyScreen(() => import('./screens/Consentimiento').then((m) => m.Consentimiento));
const AvisoSalud = lazyScreen(() => import('./screens/AvisoSalud').then((m) => m.AvisoSalud));
const Sueno = lazyScreen(() => import('./screens/Sueno').then((m) => m.Sueno));
const Compartir = lazyScreen(() => import('./screens/Compartir').then((m) => m.Compartir));
const Coach = lazyScreen(() => import('./screens/Coach').then((m) => m.Coach));
const Plan = lazyScreen(() => import('./screens/Plan').then((m) => m.Plan));
const Ciclo = lazyScreen(() => import('./screens/Ciclo').then((m) => m.Ciclo));
const MiEquipo = lazyScreen(() => import('./screens/MiEquipo').then((m) => m.MiEquipo));
const Medidas = lazyScreen(() => import('./screens/Medidas').then((m) => m.Medidas));
const Habitos = lazyScreen(() => import('./screens/Habitos').then((m) => m.Habitos));
const MiHistorial = lazyScreen(() => import('./screens/MiHistorial').then((m) => m.MiHistorial));
const Metas = lazyScreen(() => import('./screens/Metas').then((m) => m.Metas));
const Medicamentos = lazyScreen(() => import('./screens/Medicamentos').then((m) => m.Medicamentos));
const Respiracion = lazyScreen(() => import('./screens/Respiracion').then((m) => m.Respiracion));
const RespiracionIntensa = lazyScreen(() => import('./screens/RespiracionIntensa').then((m) => m.RespiracionIntensa));
const SonidosDormir = lazyScreen(() => import('./screens/SonidosDormir').then((m) => m.SonidosDormir));
const BuenasNoches = lazyScreen(() => import('./screens/BuenasNoches').then((m) => m.BuenasNoches));
const Estado = lazyScreen(() => import('./screens/Estado').then((m) => m.Estado));
const Ayuda = lazyScreen(() => import('./screens/Ayuda').then((m) => m.Ayuda));
const MedicionUx = lazyScreen(() => import('./screens/MedicionUx').then((m) => m.MedicionUx));
const Descubre = lazyScreen(() => import('./screens/Descubre').then((m) => m.Descubre));

let sessionStarted = false;

/** Inicializa auto-sync, zona horaria y Health Connect una sola vez por sesión. */
export function initSession(): Promise<void> {
  if (sessionStarted) return Promise.resolve();
  sessionStarted = true;
  startAutoSync();
  return fetch('/api/me', { credentials: 'include' })
    .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
    .then(async (me) => {
      if (!me) return;
      if (me.userId) {
        const { unsent, cleared } = await claimAccount(me.userId);
        // Con cambios sin enviar de otra cuenta, la pantalla de acceso pregunta qué hacer con ellos.
        if (unsent > 0 || cleared) {
          stopAutoSync();
          location.replace(unsent > 0 ? '/login' : '/');
          return;
        }
      }
      uxReturn();
      await applyTz(me);
      const { userId } = me;
      if (!userId || stopTzWatch) return;
      // Viaje con la app abierta: al volver a primer plano se detecta la zona nueva.
      const onVis = () => {
        if (document.visibilityState === 'visible') uxReturn();
        if (document.visibilityState === 'visible' && deviceTzChanged(userId))
          void applyTz({ ...me, tz: getUserTz() }).catch(() => undefined);
      };
      document.addEventListener('visibilitychange', onVis);
      stopTzWatch = () => {
        document.removeEventListener('visibilitychange', onVis);
        stopTzWatch = null;
      };
    })
    .catch(() => undefined);
}

let stopTzWatch: (() => void) | null = null;

async function applyTz(me: Me): Promise<void> {
  const tz = await reconcileTz(me);
  if (tz) setUserTz(tz);
  await autoSyncHealthConnect(tz ?? deviceTz());
}

/** Resetea la sesión activa (p. ej. al cerrar sesión o expirar cookie) para permitir un nuevo initSession(). */
export function resetSession(): void {
  sessionStarted = false;
  stopTzWatch?.();
  stopAutoSync();
}

const backUrl = () => {
  const d = queryDate();
  return d ? `/?date=${d}` : '/';
};

/** Lector de pantalla: anuncia la pantalla nueva (título + foco al h1) en cada cambio de ruta. */
function RouteAnnouncer() {
  const { path } = useLocation();
  useRouteAnnouncer(path);
  return null;
}

function ExerciseListMemory() {
  const { path } = useLocation();
  useEffect(() => forgetExerciseListOutside(path), [path]);
  return null;
}

function BackCoordinator() {
  const { route } = useLocation();
  useEffect(() => installBackCoordinator(route), [route]);
  return null;
}

/** Android: lo que otra app comparte con Tali Fitness (foto o texto) abre /compartir. */
function NativeShare() {
  const { route } = useLocation();
  useEffect(() => installNativeShare((path) => route(path)), [route]);
  useEffect(() => installReminderTapHandler((path) => route(path)), [route]);
  useEffect(() => installWidgetRefresh(), []);
  return null;
}

function stripQuickParam(currentUrl: string): string {
  const parsed = new URL(currentUrl, 'https://brazada.local');
  parsed.searchParams.delete('quick');
  const qs = parsed.searchParams.toString();
  return qs ? `${parsed.pathname}?${qs}` : parsed.pathname;
}

function QuickActionCoordinator() {
  const { url, query, route } = useLocation();
  const [voiceOpen, setVoiceOpen] = useState(false);
  const toast = useActionToast();

  useBackHandler(voiceOpen, () => setVoiceOpen(false));
  const voiceDialogRef = useDialogFocus(voiceOpen, () => setVoiceOpen(false));

  useEffect(() => {
    const quick = query?.quick;
    if (quick !== 'water' && quick !== 'voice') return;
    route(stripQuickParam(url), true);
    if (quick === 'water') {
      void toast
        .logWater(queryDate() ?? todayLocal())
        .then(() => {
          void syncNow().catch(() => undefined);
        })
        .catch(() => undefined);
    } else if (quick === 'voice') {
      setVoiceOpen(true);
    }
  }, [url, query?.quick, route]);

  return (
    <>
      {voiceOpen && (
        <div class="sheet-backdrop" onClick={() => setVoiceOpen(false)}>
          <div
            ref={voiceDialogRef}
            class="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Dictar entreno o agua"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="sheet-head">
              <strong>Dictar entreno o agua</strong>
              <button type="button" class="sheet-close" aria-label="Cerrar" onClick={() => setVoiceOpen(false)}>
                ×
              </button>
            </div>
            <QuickLog
              date={queryDate() ?? todayLocal()}
              onBack={() => setVoiceOpen(false)}
              onDone={(msg) => {
                setVoiceOpen(false);
                toast.show(msg);
              }}
            />
          </div>
        </div>
      )}
      {toast.node}
    </>
  );
}

function LoginRoute() {
  const { route } = useLocation();
  return (
    <Login
      onDone={() => {
        void initSession();
        route('/', true);
      }}
    />
  );
}

function PerfilRoute() {
  const { params } = useRoute();
  return (
    <Perfil
      seccion={params.seccion}
      onLogout={() => {
        resetSession();
        location.replace('/login');
      }}
    />
  );
}

function NuevaComidaRoute() {
  return <NuevaComida onDone={() => navigateBack(backUrl())} />;
}

function EditarComidaRoute(props: { id?: string }) {
  const { params } = useRoute();
  return <NuevaComida editId={props.id ?? params.id} onDone={() => navigateBack(backUrl())} />;
}

function NuevoEntrenoRoute() {
  return <NuevoEntreno onDone={() => navigateBack(backUrl())} />;
}

function EditarEntrenoRoute(props: { id?: string }) {
  const { params } = useRoute();
  const id = props.id ?? params.id;
  return (
    <EditarEntreno key={id} id={id} onDone={() => navigateBack(parentRouteFor(location.pathname, location.search))} />
  );
}

function RutinaRoute(props: { id?: string }) {
  const { params } = useRoute();
  const id = props.id ?? params.id;
  return <Rutina key={id} id={id} />;
}

function SesionEntrenoRoute(props: { id?: string }) {
  const { params } = useRoute();
  const id = props.id ?? params.id;
  return <SesionEntreno key={id} id={id} />;
}

function FichaEjercicioRoute(props: { id?: string }) {
  const { params } = useRoute();
  const id = props.id ?? params.id;
  return <FichaEjercicio key={id} id={id} />;
}

function EjercicioRoute() {
  const { route } = useLocation();
  // Al cambiar de día (del plan a la pestaña) se monta de nuevo: no debe quedar a la vista la rutina del otro día.
  return <Ejercicio key={queryDate() ?? todayLocal()} onUseDraft={(href) => route(href)} />;
}

function PlanRoute() {
  const { route } = useLocation();
  return <Plan onStart={route} />;
}

function ReproductorRutinaRoute() {
  return <ReproductorRutina onDone={() => navigateBack(backUrl())} />;
}

function CheckInRoute() {
  return <CheckIn onDone={() => navigateBack(backUrl())} />;
}

function BienvenidaRoute() {
  const { route } = useLocation();
  return <Bienvenida onDone={() => navigateBack('/')} onWeek={() => route('/bienvenida/semana')} />;
}

function BienvenidaSemanaRoute() {
  return <BienvenidaSemana onDone={() => navigateBack('/')} />;
}

function CerrarDiaRoute() {
  return <CerrarDia onDone={() => navigateBack(backUrl())} />;
}

function CompartirRoute() {
  return <Compartir onDone={() => navigateBack('/')} />;
}

function NotFound() {
  return (
    <main>
      <h1>No encontramos esa pantalla</h1>
      <p>
        <a href="/">Volver a hoy</a>
      </p>
    </main>
  );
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
    void watchSwUpdates((fn) => setActivateSw(() => fn))
      .then((c) => {
        cleanup = c;
      })
      .catch(() => undefined);
    return () => cleanup?.();
  }, []);

  return (
    <LocationProvider>
      <BackCoordinator />
      <RouteAnnouncer />
      <ExerciseListMemory />
      <NativeShare />
      <QuickActionCoordinator />
      {activateSw && (
        <div class="banner sw-banner" role="status">
          <span>Hay una versión nueva de Tali Fitness.</span>
          <button type="button" class="btn primary" onClick={() => activateSw()}>
            Actualizar
          </button>
        </div>
      )}
      <a class="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <ScreenErrorBoundary>
        <ErrorBoundary>
          <div id="contenido" tabIndex={-1}>
            <Router>
              <Route path="/" component={Hoy} />
              <Route path="/login" component={LoginRoute} />
              <Route path="/privacidad" component={Privacidad} />
              <Route path="/eliminar-cuenta" component={EliminarCuenta} />
              <Route path="/salud" component={AvisoSalud} />
              <Route path="/consentimiento" component={Consentimiento} />
              <Route path="/perfil" component={PerfilRoute} />
              <Route path="/perfil/equipo" component={MiEquipo} />
              <Route path="/perfil/:seccion" component={PerfilRoute} />
              <Route path="/comida" component={NuevaComidaRoute} />
              <Route path="/comida/nueva" component={NuevaComidaRoute} />
              <Route path="/comida/editar/:id" component={EditarComidaRoute} />
              <Route path="/entreno/nuevo" component={NuevoEntrenoRoute} />
              <Route path="/entreno/sugerido" component={EjercicioRoute} />
              <Route path="/entreno/sesion/:id" component={SesionEntrenoRoute} />
              <Route path="/entreno/ejercicio/:id" component={FichaEjercicioRoute} />
              <Route path="/entreno/editar/:id" component={EditarEntrenoRoute} />
              <Route path="/entreno/rutina/:id" component={RutinaRoute} />
              <Route path="/entreno/historial" component={HistorialEntrenos} />
              <Route path="/entreno/guiado" component={ReproductorRutinaRoute} />
              <Route path="/entreno/piscina" component={ReproductorRutinaRoute} />
              <Route path="/checkin" component={CheckInRoute} />
              <Route path="/bienvenida" component={BienvenidaRoute} />
              <Route path="/bienvenida/semana" component={BienvenidaSemanaRoute} />
              <Route path="/descubre" component={Descubre} />
              <Route path="/progreso" component={Progreso} />
              <Route path="/progreso/musculatura" component={Musculatura} />
              <Route path="/progreso/postales" component={Postales} />
              <Route path="/cerrar-dia" component={CerrarDiaRoute} />
              <Route path="/revision" component={Revision} />
              <Route path="/prueba-css" component={PruebaCSS} />
              <Route path="/hallazgos" component={Hallazgos} />
              <Route path="/sueno" component={Sueno} />
              <Route path="/revisar" component={RevisarAlimentos} />
              <Route path="/uso" component={MedicionUx} />
              <Route path="/estado" component={Estado} />
              <Route path="/ayuda" component={Ayuda} />
              <Route path="/compartir" component={CompartirRoute} />
              <Route path="/coach" component={Coach} />
              <Route path="/plan" component={PlanRoute} />
              <Route path="/ciclo" component={Ciclo} />
              <Route path="/medicamentos" component={Medicamentos} />
              <Route path="/medidas" component={Medidas} />
              <Route path="/metas" component={Metas} />
              <Route path="/habitos" component={Habitos} />
              <Route path="/historial" component={MiHistorial} />
              <Route path="/respiracion" component={Respiracion} />
              <Route path="/respiracion/intensas" component={RespiracionIntensa} />
              <Route path="/buenas-noches" component={BuenasNoches} />
              <Route path="/sonidos-dormir" component={SonidosDormir} />
              <Route default component={NotFound} />
            </Router>
          </div>
        </ErrorBoundary>
      </ScreenErrorBoundary>
      <TabBar />
    </LocationProvider>
  );
}
