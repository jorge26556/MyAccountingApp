import { parseLocalDate, toDateString, endOfMonth } from '../src/lib/dates.ts';

let uid, revision, tables;
let writes = Promise.resolve();
let stale = false;
export async function connect() {
  const response = await fetch('/api/ledger', { cache: 'no-store', redirect: 'error' });
  if (!response.ok) throw Error(String(response.status));
  ({ uid, revision, tables } = await response.json());
  if (!uid || !revision || !tables.accounts.length) throw Error('Sin libro');
}

function reportFailure() {
  stale = true;
  const node = document.getElementById('sync-error');
  if (node) node.hidden = false;
}
async function save(next) {
  if (stale) throw Error('Actualiza la página');
  try {
    const response = await fetch('/api/ledger', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tables: next, revision }),
      redirect: 'error',
    });
    if (!response.ok) throw Error();
    const ack = await response.json();
    if (ack.revision !== revision + 1) throw Error();
    revision = ack.revision;
    tables = next;
  } catch {
    reportFailure();
    throw Error('No se confirmó el guardado. Actualiza antes de reintentar.');
  }
}
function mutate(action) {
  const work = writes.then(async () => {
    const next = structuredClone(tables);
    const result = action(next);
    if (result.changed) await save(next);
    return result.data;
  });
  writes = work.catch(() => {});
  return work;
}
const normalize = (t, r) => ({
  id: crypto.randomUUID(),
  created_at: new Date().toISOString(),
  user_id: uid,
  ...(t === 'transactions'
    ? {
        transfer_group: null,
        compra_id: null,
        cuota_numero: null,
        cuota_total: null,
        recibo_path: null,
        debt_id: null,
      }
    : {}),
  ...(t === 'shopping_lists' ? { estado: 'abierta', total: null, transaction_id: null } : {}),
  ...(t === 'recurring_transactions' ? { activo: true, ultima_generacion: null } : {}),
  ...r,
});
function from(table) {
  const filters = [],
    orders = [];
  let op = 'select',
    payload,
    one = false,
    start = 0,
    end = Infinity;
  const query = {
    select() {
      return this;
    },
    eq(k, v) {
      filters.push((row) => row[k] === v);
      return this;
    },
    is(k, v) {
      return this.eq(k, v);
    },
    lt(k, v) {
      filters.push((row) => row[k] < v);
      return this;
    },
    order(k, opts = {}) {
      orders.push([k, opts.ascending === false ? -1 : 1]);
      return this;
    },
    limit(n) {
      end = n;
      return this;
    },
    range(i, j) {
      start = i;
      end = j + 1;
      return this;
    },
    single() {
      one = true;
      return this;
    },
    maybeSingle() {
      return this.single();
    },
    insert(r) {
      op = 'insert';
      payload = r;
      return this;
    },
    upsert(r) {
      op = 'upsert';
      payload = r;
      return this;
    },
    update(r) {
      op = 'update';
      payload = r;
      return this;
    },
    delete() {
      op = 'delete';
      return this;
    },
    then(resolve, reject) {
      return execute().then(resolve, reject);
    },
  };
  function apply(all) {
    const db =
      table === 'user_access' ? [{ user_id: uid, aprobado: true, es_admin: false }] : all[table];
    let rows = db.filter((row) => filters.every((match) => match(row)));
    if (op === 'insert' || op === 'upsert') {
      rows = [].concat(payload).map((item) => {
        const prev = op === 'upsert' && db.find((r) => r.id === item.id);
        if (prev) return Object.assign(prev, item);
        const row = normalize(table, item);
        db.push(row);
        return row;
      });
    }
    if (op === 'update') rows.forEach((row) => Object.assign(row, payload));
    if (op === 'delete') {
      const ids = new Set(rows.map((r) => r.id));
      all[table] = db.filter((r) => !ids.has(r.id));
      if (table === 'shopping_lists')
        all.shopping_items = all.shopping_items.filter((r) => !ids.has(r.list_id));
      if (table === 'transactions')
        for (const list of all.shopping_lists)
          if (ids.has(list.transaction_id)) list.transaction_id = null;
      const key = table === 'accounts' ? 'account_id' : table === 'debts' ? 'debt_id' : null;
      if (key)
        for (const row of [...all.transactions, ...all.recurring_transactions])
          if (ids.has(row[key])) row[key] = null;
    }
    for (const [k, d] of orders.slice().reverse())
      rows.sort((a, b) => d * (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0));
    const result = rows.slice(start, end).map((r) => ({ ...r }));
    return {
      changed: op !== 'select' && rows.length > 0,
      data: { data: one ? (result[0] ?? null) : result, count: rows.length, error: null },
    };
  }
  async function execute() {
    try {
      if (op !== 'select') return await mutate(apply);
      await writes;
      return apply(tables).data;
    } catch {
      return { data: null, error: { message: 'No se guardaron los cambios. Actualiza la página.' } };
    }
  }
  return query;
}
const user = () => ({ id: uid, email: 'Cuenta privada' });
export const supabase = {
  from,
  auth: {
    getSession: async () => ({ data: { session: { user: user() } } }),
    getUser: async () => ({ data: { user: user() } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => location.assign('/signout-with-chatgpt?return_to=/'),
  },
  storage: { getBucket: async () => ({ error: { message: 'not found' } }) },
  async rpc(name, args) {
    try {
      if (name === 'generar_mes')
        return await mutate((next) => {
          const date = parseLocalDate(args.dia),
            month = args.dia.slice(0, 7) + '-01';
          const data = [];
          for (const r of next.recurring_transactions) {
            const day = Math.min(r.dia_del_mes, endOfMonth(date).getDate());
            if (!r.activo || r.ultima_generacion >= month || day > date.getDate()) continue;
            const fecha = toDateString(new Date(date.getFullYear(), date.getMonth(), day));
            const row = normalize('transactions', {
              fecha,
              tipo: r.tipo,
              categoria: r.categoria,
              importe: r.importe,
              descripcion: r.descripcion,
              estado_pago: 'Pagado',
              account_id: r.account_id ?? args.predeterminada,
            });
            next.transactions.push(row);
            data.push(row);
            r.ultima_generacion = month;
          }
          return { changed: data.length > 0, data: { data, error: null } };
        });
      if (name === 'rename_category')
        return await mutate((next) => {
          const cat = next.categories.find((c) => c.name === args.p_old);
          if (
            !cat ||
            next.categories.some(
              (c) => c.id !== cat.id && c.name.toLowerCase() === args.p_new.toLowerCase(),
            )
          )
            throw Error();
          cat.name = args.p_new;
          for (const r of [
            ...next.transactions,
            ...next.budgets,
            ...next.recurring_transactions,
            ...next.shopping_lists,
          ])
            if (r.categoria === args.p_old) r.categoria = args.p_new;
          return { changed: true, data: { error: null } };
        });
    } catch {
      return { error: { message: 'No se confirmó el cambio' } };
    }
    return { error: { message: 'Operación no disponible' } };
  },
};
