import { build } from 'esbuild';
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

// Standalone private preview, using the real app and an in-memory adapter.
// Never read .env or register the production service worker.
const persistent = process.argv.includes('--private');
const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 ${persistent ? "import {connect} from './sites/ledger.mjs';" : ''}
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter} from 'react-router-dom';
 import './src/index.css';
 import './src/mobile.css';
 import './src/settings.css';
 import App from './src/App';
 import {ToastProvider} from './src/components/Toast';
 import ErrorBoundary from './src/components/ErrorBoundary';
 import './src/navigation.css';
 if(!window.accountingMounted){
   document.documentElement.dataset.theme='light';
   try {document.documentElement.dataset.theme=localStorage.getItem('theme')||'light'} catch {}
   const root=document.getElementById('root');
   const mount=()=>createRoot(root).render(<ErrorBoundary><ToastProvider><MemoryRouter><App/></MemoryRouter></ToastProvider></ErrorBoundary>);
   window.accountingMounted=true;
   ${
     persistent
       ? `connect().then(mount).catch(e=>{
      root.querySelector('p').textContent=e.message==='403'?'Abre el sitio con la cuenta propietaria de ChatGPT.':'No se pudo abrir el libro privado. Verifica tu conexión y vuelve a cargar.';
   });`
       : 'mount();'
   }
 }
 `,
  },
  define: {
    indexedDB: 'undefined',
    'import.meta.env.VITE_LEDGER': persistent ? 'true' : 'false',
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.MODE': '"sites"',
    'import.meta.env.PROD': 'false',
  },
  banner: {
    js: '(function(){const localStorage={getItem:()=>null,setItem:()=>{throw Error()},removeItem:()=>{}};',
  },
  footer: { js: '})();' },
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'safari15',
  jsx: 'automatic',
  write: false,
  outfile: 'app.js',
  plugins: [
    {
      name: 'offline',
      setup(builder) {
        builder.onResolve({ filter: /\/lib\/supabase$/ }, () => ({
          path: resolve(persistent ? 'sites/ledger.mjs' : 'scripts/sites-data.mjs'),
        }));
        builder.onLoad({ filter: /lib\/supabase\.ts$/ }, () => {
          throw Error('Real client forbidden in sandbox');
        });
      },
    },
  ],
});
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text;
const css = result.outputFiles.find((f) => f.path.endsWith('.css')).text;
if (/VITE_SUPABASE|supabase\.co|https:\/\/.*\.supabase\.com/.test(js)) throw Error('Unexpected backend');

const key = createHash('sha256')
  .update(js + css)
  .digest('hex')
  .slice(0, 12);
const dir = 'dist-ssr/sites-' + key;
await mkdir(dir + '/assets/ocr/es', { recursive: true });
for (const [out, source] of Object.entries({
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'es/spa.traineddata.gz': '@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz',
}))
  await copyFile('node_modules/' + source, dir + '/assets/ocr/' + out);
await copyFile('public/dyango-finance.svg', dir + '/dyango-finance.svg');
await writeFile(dir + '/app-' + key + '.js', js);
await writeFile(dir + '/app-' + key + '.css', css);
await writeFile(
  dir + '/start-' + key + '.js',
  `if(!window.accountingMounted){document.getElementById('fallback').media='all';const tag=document.createElement('script');tag.src='./app-${key}.js';document.head.appendChild(tag)}`,
);
await writeFile(
  dir + '/index.html',
  `<!doctype html><html lang="es-CO" data-theme="light"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><title>DyangoFinance · ${persistent ? 'Finanzas privadas' : 'Prueba privada'}</title>
<link rel="icon" href="./dyango-finance.svg">
<style>${css}</style><link rel="stylesheet" href="./app-${key}.css" media="print" id="fallback">
</head><body><div hidden id="sync-error" style="position:fixed;inset:0;z-index:99999;background:#fff;color:#142e35;padding:3rem" role="alert"><h2>Guardado sin confirmar</h2><p>El libro cambió en otra ventana o se perdió la conexión. Revisa los movimientos antes de repetir la operación.</p><a href="/">Cargar la última versión</a></div><div id="root"><main style="padding:2rem;font-family:system-ui"><h1>DyangoFinance</h1>
<p>${persistent ? 'Abriendo tu libro privado…' : 'Abriendo la prueba con datos ficticios…'}</p><p>Si no se abre, vuelve a intentarlo en Safari con tu cuenta de ChatGPT.</p>
<a href="./?retry=${key}">Volver a cargar</a></main></div>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script><script defer src="./start-${key}.js"></script></body></html>`,
);
console.log(dir);
