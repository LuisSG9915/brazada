import { useEffect, useState } from 'preact/hooks';
import { LocationProvider, Router, Route, useLocation, useRoute } from 'preact-iso';
import { Hoy } from './screens/Hoy';
import { Login } from './screens/Login';
import { Perfil } from './screens/Perfil';
import { NuevaComida } from './screens/NuevaComida';
import { NuevoEntreno } from './screens/NuevoEntreno';
import { SugerenciaEntreno } from './screens/SugerenciaEntreno';
import { ReproductorRutina } from './screens/ReproductorRutina';
import { CheckIn } from './screens/CheckIn';
import { Bienvenida } from './screens/Bienvenida';
import { BienvenidaSemana } from './screens/BienvenidaSemana';
import { RevisarAlimentos } from './screens/RevisarAlimentos';
import { Progreso } from './screens/Progreso';
import { CerrarDia } from './screens/CerrarDia';
import { Revision } from './screens/Revision';
import { PruebaCSS } from './screens/PruebaCSS';
import { Hallazgos } from './screens/Hallazgos';
import { Privacidad } from './screens/Privacidad';
import { Sueno } from './screens/Sueno';
import { TabBar } from './components/TabBar';
import { watchSwUpdates } from './sw-update';
import { queryDate } from './today';

const backUrl = () => {
  const d = queryDate();
  return d ? `/?date=${d}` : '/';
};

function LoginRoute() {
  const { route } = useLocation();
  return <Login onDone={() => route('/', true)} />;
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

function NotFound() {
  return <main><h1>No encontramos esa pantalla</h1><p><a href="/">Volver a hoy</a></p></main>;
}

export function App() {
  const [activateSw, setActivateSw] = useState<(() => void) | null>(null);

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
      <Router>
        <Route path="/" component={Hoy} />
        <Route path="/login" component={LoginRoute} />
        <Route path="/privacidad" component={Privacidad} />
        <Route path="/perfil" component={Perfil} />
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
        <Route default component={NotFound} />
      </Router>
      <TabBar />
    </LocationProvider>
  );
}
