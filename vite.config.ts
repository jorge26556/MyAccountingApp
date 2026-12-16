import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const files = new Map([
  ['/assets/ocr/worker.min.js', 'node_modules/tesseract.js/dist/worker.min.js'],
  [
    '/assets/ocr/tesseract-core-lstm.wasm.js',
    'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  ],
  [
    '/assets/ocr/es/spa.traineddata.gz',
    'node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz',
  ],
]);
export default defineConfig(({ mode }) => ({
  define:
    mode === 'demo'
      ? {
          'import.meta.env.VITE_SUPABASE_URL': 'undefined',
          'import.meta.env.VITE_SUPABASE_ANON_KEY': 'undefined',
        }
      : {},
  plugins: [
    react(),
    {
      name: 'recibos-locales',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return mode === 'demo'
            ? html
                .replace('/src/main.tsx', '/src/demo.tsx')
                .replace('MyContabilidadApp — Finanzas personales', 'MyAccountingApp · Prueba privada')
                .replace(/<link[^>]*fonts\.[^>]*>/g, '')
            : html;
        },
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const file = files.get(req.url ?? '');
          if (!file) return next();
          res.setHeader(
            'Content-Type',
            file.endsWith('js') ? 'application/javascript' : 'application/octet-stream',
          );
          res.end(readFileSync(file));
        });
      },
      generateBundle() {
        for (const [url, path] of files)
          this.emitFile({ type: 'asset', fileName: url.slice(1), source: readFileSync(path) });
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        /**
         * Sin esto todo sale en un solo archivo de ~895 kB, y cualquier cambio
         * minimo en la app obliga a volver a descargar recharts entero. Al
         * separarlo, las dependencias grandes se quedan en la cache del
         * navegador entre despliegues.
         */
        manualChunks:
          mode === 'demo'
            ? undefined
            : {
                react: ['react', 'react-dom', 'react-router-dom'],
                charts: ['recharts'],
                supabase: ['@supabase/supabase-js'],
              },
      },
    },
  },
}));
