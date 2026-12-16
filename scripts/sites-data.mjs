// Only bundled by build-sites.mjs. No network, API keys, real login or storage.
const uid = crypto.randomUUID();
const user = { id: uid, email: 'demo@example.invalid' };
const now = new Date();
const day = (offset = 0) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
};
const tables = {
  user_access: [{ aprobado: true, es_admin: false }],
  profiles: [{ ...user, id_user: 'Demo' }],
  accounts: [
    { id: 'bank', nombre: 'Cuenta principal', tipo: 'Banco', saldo_inicial: 1250000, orden: 0 },
    { id: 'save', nombre: 'Fondo de ahorro', tipo: 'Ahorro', saldo_inicial: 850000, orden: 1 },
    { id: 'card', nombre: 'Tarjeta de crédito', tipo: 'Tarjeta', saldo_inicial: -180000, orden: 2 },
  ],
  categories: [
    'Salario',
    'Vivienda',
    'Mercado',
    'Transporte',
    'Servicios',
    'Restaurantes',
    'Viajes',
    'Extra',
  ].map((name) => ({ name })),
  savings_goals: [{ name: 'Viaje', amount: 4800000 }],
  budgets: [
    { categoria: 'Mercado', amount: 580000 },
    { categoria: 'Restaurantes', amount: 300000 },
  ],
  debts: [
    {
      id: 'loan',
      persona: 'Alex',
      tipo: 'me_deben',
      descripcion: 'Compra compartida',
      fecha_limite: day(5),
    },
  ],
  shopping_lists: [{ id: 'list', nombre: 'Mercado semanal', categoria: 'Mercado', estado: 'abierta' }],
  shopping_items: ['Fruta', 'Pan', 'Café'].map((nombre, orden) => ({
    nombre,
    orden,
    list_id: 'list',
    cantidad: '1',
    precio: [18000, 8500, 23000][orden],
  })),
  recurring_transactions: [
    {
      tipo: 'Gasto',
      importe: 65000,
      dia_del_mes: 26,
      activo: true,
      ultima_generacion: day(1 - now.getDate()),
      categoria: 'Servicios',
      descripcion: 'Internet',
      account_id: 'bank',
    },
  ],
  transactions: [
    [0, 'Salario', 3800000, 'Nómina'],
    [0, 'Vivienda', 1420000, 'Arriendo'],
    [0, 'Mercado', 245000, 'Supermercado #compartido'],
    [0, 'Restaurantes', 64000, 'Almuerzo /comida #compartido', 'card'],
    [0, 'Transporte', 87000, 'Transporte mensual'],
    [0, 'Préstamo', 95000, 'Compra compartida'],
    [2, 'Servicios', 148000, 'Energía'],
    [6, 'Mercado', 180000, 'Compra semanal'],
    [-32, 'Mercado', 296000, 'Supermercado'],
    [-32, 'Salario', 3800000, 'Nómina'],
    [-32, 'Vivienda', 1420000, 'Arriendo'],
  ].map(([offset, categoria, importe, descripcion, account_id = 'bank']) => ({
    fecha: day(offset),
    categoria,
    importe,
    descripcion,
    account_id,
    tipo: categoria === 'Salario' ? 'Ingreso' : 'Gasto',
    estado_pago: offset > 0 ? 'Pendiente' : 'Pagado',
    debt_id: categoria === 'Préstamo' ? 'loan' : null,
  })),
};
const normalize = (table, row) => ({
  id: crypto.randomUUID(),
  created_at: new Date().toISOString(),
  user_id: uid,
  ...(table === 'transactions'
    ? { transfer_group: null, compra_id: null, recibo_path: null, debt_id: null }
    : {}),
  ...(table === 'shopping_lists' ? { estado: 'abierta' } : {}),
  ...row,
});
for (const [t, rows] of Object.entries(tables)) tables[t] = rows.map((row) => normalize(t, row));
const history = [];
const record = (accion, row) =>
  history.unshift({
    evento: history.length + 1,
    accion,
    movimiento: row.id,
    instante: new Date().toISOString(),
  });
function from(table) {
  const filters = [],
    orders = [];
  let op = 'select',
    payload,
    one = false,
    start = 0,
    end = Infinity;
  return {
    select() {
      return this;
    },
    eq(k, v) {
      filters.push((r) => r[k] === v);
      return this;
    },
    is(k, v) {
      return this.eq(k, v);
    },
    lt(k, v) {
      filters.push((r) => r[k] < v);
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
    insert(rows) {
      op = 'insert';
      payload = rows;
      return this;
    },
    upsert(rows) {
      op = 'upsert';
      payload = rows;
      return this;
    },
    update(patch) {
      op = 'update';
      payload = patch;
      return this;
    },
    delete() {
      op = 'delete';
      return this;
    },
    then(resolve, reject) {
      try {
        const db = tables[table];
        let rows = db.filter((row) => filters.every((f) => f(row)));
        if (op === 'insert' || op === 'upsert') {
          rows = [].concat(payload).map((item) => {
            const previous = op === 'upsert' && db.find((r) => r.id === item.id);
            if (previous) return Object.assign(previous, item);
            const row = normalize(table, item);
            db.push(row);
            return row;
          });
        }
        if (op === 'update') rows.forEach((r) => Object.assign(r, payload));
        if (op === 'delete') {
          const removed = new Set(rows.map((r) => r.id));
          tables[table] = db.filter((r) => !removed.has(r.id));
          if (table === 'shopping_lists')
            tables.shopping_items = tables.shopping_items.filter((r) => !removed.has(r.list_id));
          if (table === 'accounts' || table === 'debts') {
            const key = table === 'accounts' ? 'account_id' : 'debt_id';
            for (const r of [...tables.transactions, ...tables.recurring_transactions])
              if (removed.has(r[key])) r[key] = null;
          }
        }
        if (table === 'transactions' && op !== 'select')
          rows.forEach((row) => record(op.toUpperCase(), row));
        for (const [k, direction] of orders.reverse())
          rows.sort((a, b) => direction * (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0));
        const data = rows.slice(start, end).map((r) => ({ ...r }));
        resolve({ data: one ? (data[0] ?? null) : data, count: rows.length, error: null });
      } catch (error) {
        reject(error);
      }
    },
  };
}
const unavailable = () => ({
  data: null,
  error: { message: 'Esta acción requiere la aplicación conectada.' },
});
export const supabase = {
  from,
  auth: {
    getSession: async () => ({ data: { session: { user } } }),
    getUser: async () => ({ data: { user } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => location.reload(),
    updateUser: unavailable,
  },
  storage: { getBucket: async () => ({ error: { message: 'not found' } }) },
  async rpc(name, args) {
    if (name === 'historial_reciente') return { data: history.slice(0, 50) };
    if (name === 'generar_mes') return { error: { code: 'PGRST202' } };
    if (name === 'rename_category') {
      for (const row of tables.categories) if (row.name === args.p_old) row.name = args.p_new;
      for (const row of [
        ...tables.transactions,
        ...tables.recurring_transactions,
        ...tables.shopping_lists,
        ...tables.budgets,
      ])
        if (row.categoria === args.p_old) row.categoria = args.p_new;
      return { error: null };
    }
    return unavailable();
  },
};
