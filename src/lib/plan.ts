import { esNeutro, saldosPorCuenta, saldoTotal } from './accounts';
import { construirAgenda, fechaDelRecurrente } from './agenda';
import { addMonths, endOfMonth, parseLocalDate, toDateString, toMonthKey } from './dates';
import { estadoDeDeuda } from './deudas';
import type { Account, Debt, Transaction } from '../types';
import type { RecurringTransaction } from '../services/extras';

export type Entry = Omit<Transaction, 'user_id' | 'id'>;
export type Ledger = {
  accounts: Account[];
  transactions: Transaction[];
  debts: Debt[];
  recurring: RecurringTransaction[];
};
const round = (x: number) => Math.round(x * 100) / 100;
export function plan(
  { accounts, transactions, debts, recurring }: Ledger,
  now: Date,
  horizon: number,
  extra: number,
) {
  const balances = saldosPorCuenta(accounts, transactions);
  const opening = saldoTotal(balances);
  const paid = transactions.filter((t) => t.estado_pago === 'Pagado');
  const loans = debts.map((d) => estadoDeDeuda(d, paid));
  const net = round(
    opening + loans.reduce((s, l) => s + (l.deuda.tipo === 'debo' ? -1 : 1) * l.pendiente, 0),
  );
  const agenda = construirAgenda(
    transactions.filter((t) => !t.transfer_group),
    recurring,
    now,
    loans,
  );
  const events = agenda.items.map(({ fecha, importe, tipo }) => ({
    date: fecha < now ? now : fecha,
    amount: tipo === 'Ingreso' ? importe : -importe,
  }));
  const last = endOfMonth(addMonths(now, horizon - 1));
  for (let i = 1; i < horizon; i++) {
    const month = addMonths(now, i);
    for (const r of recurring)
      if (r.activo && (!r.ultima_generacion || r.ultima_generacion < month))
        events.push({
          date: fechaDelRecurrente(r.dia_del_mes, month),
          amount: (r.tipo === 'Ingreso' ? 1 : -1) * Math.abs(r.importe),
        });
  }
  if (extra) events.push({ date: now, amount: -extra });
  const days = new Map<string, number>();
  for (const { date, amount } of events) {
    if (date > last) continue;
    const key = toDateString(date);
    days.set(key, round((days.get(key) ?? 0) + amount));
  }
  let closing = opening,
    low = opening,
    lowDate = toDateString(now);
  const ordered = Array.from(days).sort(([a], [b]) => a.localeCompare(b));
  const months = Array.from({ length: horizon }, (_, i) => {
    const month = toMonthKey(addMonths(now, i));
    let change = 0;
    for (const [day, amount] of ordered) {
      if (!day.startsWith(month)) continue;
      closing = round(closing + amount);
      change = round(change + amount);
      if (closing < low) {
        low = closing;
        lowDate = day;
      }
    }
    return { month, change, closing };
  });
  return { opening, net, balances, months, low, lowDate, agenda };
}

export function insights(transactions: Transaction[], now: Date) {
  const groups = new Map<string, { current: number; previous: number }>();
  const current = toMonthKey(now),
    prior = toMonthKey(addMonths(now, -1));
  for (const t of transactions) {
    if (
      t.tipo !== 'Gasto' ||
      esNeutro(t) ||
      t.estado_pago !== 'Pagado' ||
      t.fecha.getDate() > now.getDate()
    )
      continue;
    const key = toMonthKey(t.fecha);
    if (key !== current && key !== prior) continue;
    const group = groups.get(t.categoria) ?? { current: 0, previous: 0 };
    group[key === current ? 'current' : 'previous'] += Math.abs(t.importe);
    groups.set(t.categoria, group);
  }
  return Array.from(groups, ([category, g]) => ({
    category,
    ...g,
    difference: round(g.current - g.previous),
  })).sort((a, b) => b.difference - a.difference);
}

export function reconcile(csv: string, account: string, category: string, transactions: Transaction[]) {
  if (!account || !category) throw Error('Selecciona cuenta y categoría.');
  const lines = csv.trim().split(/\r?\n/);
  if (
    lines.shift()?.trim().toLowerCase() !== 'fecha;importe;descripcion' ||
    !lines.length ||
    lines.length > 500
  )
    throw Error('Usa el encabezado indicado y entre 1 y 500 filas.');
  const keys = new Set(
    transactions
      .filter((t) => t.account_id === account)
      .map((t) => [toDateString(t.fecha), t.tipo, Math.round(Math.abs(t.importe) * 100)].join('|')),
  );
  return lines.map((line, i) => {
    const [date, raw, descripcion, ...rest] = line.split(';').map((x) => x.trim());
    const fecha = parseLocalDate(date),
      value = Number(raw?.replace(',', '.'));
    if (
      rest.length ||
      !descripcion ||
      toDateString(fecha) !== date ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^[-+]?\d{1,12}([.,]\d{1,2})?$/.test(raw) ||
      !value
    )
      throw Error('Revisa la fila ' + (i + 2));
    const row: Entry = {
      fecha,
      importe: Math.abs(value),
      tipo: value < 0 ? 'Gasto' : 'Ingreso',
      descripcion,
      categoria: category,
      estado_pago: 'Pagado',
      account_id: account,
      transfer_group: null,
      debt_id: null,
      compra_id: null,
      cuota_numero: null,
      cuota_total: null,
      recibo_path: null,
    };
    const key = [date, row.tipo, Math.round(row.importe * 100)].join('|');
    const possible = keys.has(key);
    keys.add(key);
    return { row, possible };
  });
}

export function receiptTotal(text: string) {
  const line = text
    .split('\n')
    .reverse()
    .find((s) => /\btotal\b/i.test(s) && !/sub\s*total/i.test(s));
  const raw = line?.match(/\d[\d.,]*/g)?.at(-1);
  if (!raw) return null;
  const amount = Number(raw.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}
export function cardCycle(
  account: Account,
  balance: number,
  transactions: Transaction[],
  cut: number,
  due: number,
  now: Date,
) {
  const next = fechaDelRecurrente(+cut, now) < now ? addMonths(now, 1) : now;
  const end = fechaDelRecurrente(+cut, next);
  const dueDate =
    fechaDelRecurrente(+due, next) > end
      ? fechaDelRecurrente(+due, next)
      : fechaDelRecurrente(+due, addMonths(next, 1));
  const owed = Math.max(0, -balance);
  const pending = transactions
    .filter(
      (t) =>
        t.account_id === account.id &&
        t.estado_pago === 'Pendiente' &&
        t.tipo === 'Gasto' &&
        t.fecha <= end,
    )
    .reduce((s, t) => s + Math.abs(t.importe), 0);
  return { end, dueDate, owed, pending };
}
export function taggedExpenses(transactions: Transaction[], now: Date) {
  const groups = new Map<string, number>();
  for (const t of transactions) {
    if (
      esNeutro(t) ||
      t.tipo !== 'Gasto' ||
      t.estado_pago !== 'Pagado' ||
      toMonthKey(t.fecha) !== toMonthKey(now) ||
      t.fecha > now
    )
      continue;
    const tags = new Set(
      t.descripcion
        .toLowerCase()
        .match(/(?:^|\s)[#/]([\p{L}\d_-]+)/gu)
        ?.map((x) => x.trim()),
    );
    for (const tag of tags) groups.set(tag, (groups.get(tag) ?? 0) + Math.abs(t.importe));
  }
  return groups;
}
