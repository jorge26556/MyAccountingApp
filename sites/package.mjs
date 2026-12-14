import { readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const [folder, out] = process.argv.slice(2);
const assets = {};
for (const key of readdirSync(folder, { recursive: true })) {
  if (!/\.(html|js|css|png|svg|gz)$/.test(key)) continue;
  const type = key.endsWith('.html')
    ? 'text/html; charset=utf-8'
    : key.endsWith('.js')
      ? 'application/javascript'
      : key.endsWith('.css')
        ? 'text/css'
        : key.endsWith('.svg')
          ? 'image/svg+xml'
          : key.endsWith('.png')
            ? 'image/png'
            : 'application/octet-stream';
  assets['/' + key] = [type, gzipSync(readFileSync(folder + '/' + key)).toString('base64')];
}
function serveAsset(path) {
  const file = assets[path === '/' ? '/index.html' : path];
  if (!file) return new Response('Not found', { status: 404 });
  const [type, bytes] = file;
  const body = new Response(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))).body.pipeThrough(
    new DecompressionStream('gzip'),
  );
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
mkdirSync(out + '/dist/server', { recursive: true });
mkdirSync(out + '/dist/.openai', { recursive: true });
cpSync(out + '/.openai/hosting.json', out + '/dist/.openai/hosting.json');
cpSync('sites/drizzle', out + '/drizzle', { recursive: true });
writeFileSync(
  out + '/dist/server/index.js',
  readFileSync('sites/worker.mjs', 'utf8') +
    '\n' +
    serveAsset.toString() +
    '\nconst assets=' +
    JSON.stringify(assets) +
    ';\n',
);
