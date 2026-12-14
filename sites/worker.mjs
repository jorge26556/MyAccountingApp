const names = [
  'accounts',
  'categories',
  'savings_goals',
  'budgets',
  'recurring_transactions',
  'debts',
  'transactions',
  'shopping_lists',
  'shopping_items',
];
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
const digest = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));
const headers = {
  'Content-Type': 'application/json',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
function result(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}
function valid(tables, uid) {
  if (!uid || !tables || names.some((n) => !Array.isArray(tables[n]))) return false;
  if (Object.keys(tables).some((n) => !names.includes(n))) return false;
  const ids = {};
  for (const n of names) {
    ids[n] = new Set();
    for (const row of tables[n]) {
      if (typeof row?.id !== 'string' || !row.id || ids[n].has(row.id) || row.user_id !== uid)
        return false;
      ids[n].add(row.id);
    }
  }
  for (const t of tables.transactions) {
    if (
      !Number.isFinite(t.importe) ||
      t.importe < 0 ||
      !['Ingreso', 'Gasto'].includes(t.tipo) ||
      !['Pagado', 'Pendiente'].includes(t.estado_pago)
    )
      return false;
    if ((t.account_id && !ids.accounts.has(t.account_id)) || (t.debt_id && !ids.debts.has(t.debt_id)))
      return false;
  }
  return (
    tables.accounts.every((a) => Number.isFinite(a.saldo_inicial)) &&
    tables.shopping_items.every((r) => ids.shopping_lists.has(r.list_id)) &&
    tables.shopping_lists.every((r) => !r.transaction_id || ids.transactions.has(r.transaction_id)) &&
    tables.recurring_transactions.every((r) => !r.account_id || ids.accounts.has(r.account_id))
  );
}
async function keyFor(env) {
  if (!/^[a-f0-9]{64}$/.test(env.LEDGER_KEY)) throw Error();
  return crypto.subtle.importKey(
    'raw',
    Uint8Array.from(env.LEDGER_KEY.match(/../g), (x) => parseInt(x, 16)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
}
const params = (slot, revision, iv) => ({
  name: 'AES-GCM',
  iv,
  additionalData: encoder.encode(slot + '-' + revision),
});
async function seal(key, slot, version, bytes) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(params(slot, version, nonce), key, bytes);
  return [nonce.buffer, encrypted];
}
const open = (key, row) =>
  crypto.subtle.decrypt(
    params(row.slot, row.revision, new Uint8Array(row.nonce)),
    key,
    new Uint8Array(row.contenido),
  );
const read = (db, slot) => db.prepare('SELECT * FROM finanzas WHERE slot=?').bind(slot).first();
async function verify(env, key) {
  const original = await read(env.DB, 'original');
  const active = await read(env.DB, 'activo');
  if (!original || !active) return result({ imported: false }, 404);
  const initial = await digest(await open(key, original));
  const current = await digest(await open(key, active));
  return result({
    imported: true,
    originalMatches: initial === env.IMPORT_HASH,
    activeMatches: current === initial,
    revision: active.revision,
  });
}
async function api(req, env, path) {
  const visitor = req.headers.get('oai-authenticated-user-id');
  const mail = req.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  const denied = () => result({ error: 'Acceso restringido' }, 403);
  const key = await keyFor(env);
  // Private dispatch supplies no visitor for authorized service traffic.
  if (path === '/api/import' && !visitor && env.IMPORT_HASH) {
    if (req.method === 'GET') return verify(env, key);
    if (req.method !== 'POST' || req.headers.get('Origin')) return denied();
    if (await read(env.DB, 'original')) return result({ error: 'Ya importado' }, 409);
    const { payload } = await req.json();
    if (typeof payload !== 'string' || payload.length > 1600000) return denied();
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    if ((await digest(bytes)) !== env.IMPORT_HASH) return denied();
    const data = JSON.parse(decoder.decode(bytes));
    if (!valid(data, data.accounts?.[0]?.user_id)) return result({ error: 'Relaciones inválidas' }, 422);
    const inserts = [];
    for (const slot of ['original', 'activo']) {
      const [nonce, cipher] = await seal(key, slot, 1, bytes);
      inserts.push(
        env.DB.prepare('INSERT INTO finanzas(slot,revision,nonce,contenido) VALUES (?,1,?,?)').bind(
          slot,
          nonce,
          cipher,
        ),
      );
    }
    await env.DB.batch(inserts);
    return verify(env, key);
  }
  if (path !== '/api/ledger' || !visitor) return denied();
  if (
    req.method !== 'GET' &&
    (req.method !== 'PUT' ||
      req.headers.get('Origin') !== new URL(req.url).origin ||
      req.headers.get('Content-Type') !== 'application/json')
  )
    return denied();
  const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
  const row = await read(db, 'activo');
  if (!row) return result({ error: 'Importación en curso' }, 503);
  if (!row.propietario) {
    if (req.method !== 'GET' || !mail || !env.OWNER_MAIL || mail !== env.OWNER_MAIL.toLowerCase())
      return denied();
    const claim = await db
      .prepare("UPDATE finanzas SET propietario=? WHERE slot='activo' AND propietario IS NULL")
      .bind(visitor)
      .run();
    if (!claim.meta.changes) return result({ error: 'Recarga la sesión' }, 409);
  } else if (row.propietario !== visitor) return denied();
  const current = JSON.parse(decoder.decode(await open(key, row)));
  const uid =
    current.accounts?.[0]?.user_id ||
    current.transactions?.[0]?.user_id ||
    current.categories?.[0]?.user_id;
  if (req.method === 'GET') return result({ revision: row.revision, tables: current, uid });
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > 1300000) return result({ error: 'Límite de almacenamiento' }, 413);
  const { revision, tables } = JSON.parse(decoder.decode(bytes));
  if (revision !== row.revision) return result({ error: 'Versión desactualizada' }, 409);
  if (!valid(tables, uid) || !tables.accounts.length) return result({ error: 'Datos inválidos' }, 422);
  const [nonce, cipher] = await seal(
    key,
    'activo',
    revision + 1,
    encoder.encode(JSON.stringify(tables)),
  );
  const saved = await db
    .prepare(
      "UPDATE finanzas SET revision=revision+1,nonce=?,contenido=?,actualizado=CURRENT_TIMESTAMP WHERE slot='activo' AND revision=? AND propietario=?",
    )
    .bind(nonce, cipher, revision, visitor)
    .run();
  return saved.meta.changes === 1
    ? result({ revision: revision + 1 })
    : result({ error: 'Versión desactualizada' }, 409);
}
export default {
  async fetch(req, env) {
    try {
      const path = new URL(req.url).pathname;
      if (path.startsWith('/api/')) return await api(req, env, path);
      if (req.method !== 'GET' && req.method !== 'HEAD') return result({}, 405);
      return serveAsset(path);
    } catch (err) {
      const code = ['TypeError', 'OperationError', 'SyntaxError', 'RangeError'].includes(err.name)
        ? err.name
        : 'DB';
      return result({ error: 'No se completó la operación', code }, 500);
    }
  },
};
