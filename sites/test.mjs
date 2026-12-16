import worker from './worker.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
const db = new DatabaseSync(':memory:');
db.exec(readFileSync('sites/drizzle/0000_finanzas.sql', 'utf8'));
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return {
      bind(...args) {
        const params = args.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v));
        return {
          first: () => {
            const row = stmt.get(...params);
            return row
              ? { ...row, nonce: Array.from(row.nonce), contenido: Array.from(row.contenido) }
              : null;
          },
          run: () => ({ meta: stmt.run(...params) }),
        };
      },
    };
  },
  batch: (stmts) => stmts.map((s) => s.run()),
};
const uid = 'fiction';
const data = {
  accounts: [{ id: 'one', saldo_inicial: 45, user_id: uid }],
  categories: [],
  transactions: [],
  shopping_items: [],
  shopping_lists: [],
  savings_goals: [],
  budgets: [],
  debts: [],
  recurring_transactions: [],
};
const text = JSON.stringify(data);
const env = {
  DB,
  OWNER_MAIL: 'owner@example.invalid',
  LEDGER_KEY: randomBytes(32).toString('hex'),
  IMPORT_HASH: createHash('sha256').update(text).digest('hex'),
};
const url = 'https://test.invalid';
const headers = {
  'oai-authenticated-user-id': 'owner',
  'oai-authenticated-user-email': env.OWNER_MAIL,
  Origin: url,
  'Content-Type': 'application/json',
};
const api = (path, method = 'GET', headers = {}, body) =>
  worker.fetch(new Request(url + '/api/' + path, { method, headers, body: JSON.stringify(body) }), env);
const copy = { payload: Buffer.from(text).toString('base64') };
assert.equal((await api('import', 'POST', {}, { payload: 'YWJj' })).status, 403);
assert.equal((await api('import', 'POST', {}, copy)).status, 200);
assert.equal((await api('import', 'POST', {}, copy)).status, 409);
assert.equal((await api('ledger')).status, 403);
assert.equal(
  (await api('ledger', 'GET', { ...headers, 'oai-authenticated-user-email': 'other@example.invalid' }))
    .status,
  403,
);
assert.deepEqual((await (await api('ledger', 'GET', headers)).json()).tables, data);
assert.equal(
  (await api('ledger', 'GET', { ...headers, 'oai-authenticated-user-id': 'other' })).status,
  403,
);
assert.equal(
  (
    await api(
      'ledger',
      'PUT',
      { ...headers, Origin: 'https://other.invalid' },
      { revision: 1, tables: data },
    )
  ).status,
  403,
);
data.accounts[0].saldo_inicial = 65;
assert.equal((await api('ledger', 'PUT', headers, { revision: 1, tables: data })).status, 200);
assert.equal((await api('ledger', 'PUT', headers, { revision: 1, tables: data })).status, 409);
assert.deepEqual((await (await api('ledger', 'GET', headers)).json()).tables, data);
assert.equal((await (await api('import')).json()).originalMatches, true);
console.log('OK: import, owner, origin, encryption, revision, reload and original');

// Exercise the same adapter used in the browser without contacting a live Site.
const { connect, supabase } = await import('./ledger.mjs');
const previous = globalThis.fetch;
globalThis.fetch = (path, options = {}) =>
  api(
    path.split('/').pop(),
    options.method || 'GET',
    headers,
    options.body ? JSON.parse(options.body) : undefined,
  );
try {
  await connect();
  const session = await supabase.auth.getSession();
  assert.equal(session.data.session.user.id, uid);
  const row = {
    user_id: uid,
    account_id: 'one',
    importe: 8,
    tipo: 'Gasto',
    estado_pago: 'Pagado',
    fecha: '2026-01-01',
    categoria: 'Prueba',
  };
  const inserted = await supabase.from('transactions').insert(row).select().single();
  assert.equal(inserted.error, null);
  await connect();
  const page = await supabase.from('transactions').select('*').eq('user_id', uid).range(0, 499);
  assert.equal(page.count, 1);
  assert.equal(page.data[0].importe, 8);
  const remove = await supabase.from('transactions').delete().eq('id', inserted.data.id);
  assert.equal(remove.error, null);
  await connect();
  assert.equal((await supabase.from('transactions').select('*')).count, 0);
  console.log('OK: client insert, reload, paginated query and removal');
} finally {
  globalThis.fetch = previous;
}
