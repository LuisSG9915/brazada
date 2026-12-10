import { LocationProvider, Router, Route, useLocation } from 'preact-iso';
import { Hoy } from './screens/Hoy';
import { Login } from './screens/Login';
import { Perfil } from './screens/Perfil';

function LoginRoute() {
  const { route } = useLocation();
  return <Login onDone={() => route('/', true)} />;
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
        <Route default component={NotFound} />
      </Router>
    </LocationProvider>
  );
}
