import { LocationProvider, Router, Route, useLocation } from 'preact-iso';
import { Hoy } from './screens/Hoy';
import { Login } from './screens/Login';
import { Perfil } from './screens/Perfil';
import { NuevaComida } from './screens/NuevaComida';
import { NuevoEntreno } from './screens/NuevoEntreno';
import { CheckIn } from './screens/CheckIn';

function LoginRoute() {
  const { route } = useLocation();
  return <Login onDone={() => route('/', true)} />;
}

function NuevaComidaRoute() {
  const { route } = useLocation();
  return <NuevaComida onDone={() => route('/')} />;
}

function NuevoEntrenoRoute() {
  const { route } = useLocation();
  return <NuevoEntreno onDone={() => route('/')} />;
}

function CheckInRoute() {
  const { route } = useLocation();
  return <CheckIn onDone={() => route('/')} />;
}

function NotFound() {
  return <main><h1>No encontramos esa pantalla</h1><p><a href="/">Volver a hoy</a></p></main>;
}

export function App() {
  return (
    <LocationProvider>
      <Router>
        <Route path="/" component={Hoy} />
        <Route path="/login" component={LoginRoute} />
        <Route path="/perfil" component={Perfil} />
        <Route path="/comida/nueva" component={NuevaComidaRoute} />
        <Route path="/entreno/nuevo" component={NuevoEntrenoRoute} />
        <Route path="/checkin" component={CheckInRoute} />
        <Route default component={NotFound} />
      </Router>
    </LocationProvider>
  );
}
