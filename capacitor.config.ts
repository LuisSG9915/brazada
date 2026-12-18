import type { CapacitorConfig } from '@capacitor/cli';

// La app Android es un contenedor de la PWA desplegada: mismo origen, misma cookie de sesión.
// Define BRAZADA_URL con el dominio de producción antes de `npx cap sync android`.
const url = process.env.BRAZADA_URL;
if (!url) throw new Error('Define BRAZADA_URL (https://tu-dominio) para configurar Capacitor.');

const config: CapacitorConfig = {
  appId: 'app.brazada',
  appName: 'Tali Fitness',
  webDir: 'dist/client',
  server: { url, androidScheme: 'https' },
};
export default config;
