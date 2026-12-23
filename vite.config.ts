import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { version } from './package.json';

// En desarrollo la app vive en la raíz; el build de producción se publica
// en GitHub Pages bajo /faro/.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/faro/' : '/',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
}));
