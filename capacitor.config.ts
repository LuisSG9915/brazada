import type { CapacitorConfig } from '@capacitor/cli';

// La app Android carga la PWA desplegada vía server.url: mismo origen, misma cookie de sesión.
// `android-web` contiene solo una página mínima de respaldo para no empaquetar ~46 MB no usados en el APK.
// Define BRAZADA_URL con el dominio de producción antes de `npx cap sync android`.
const url = process.env.BRAZADA_URL;
if (!url) throw new Error('Define BRAZADA_URL (https://tu-dominio) para configurar Capacitor.');

const config: CapacitorConfig = {
  appId: 'app.brazada',
  appName: 'Tali Fitness',
  webDir: 'android-web',
  server: { url, androidScheme: 'https' },
};
export default config;
