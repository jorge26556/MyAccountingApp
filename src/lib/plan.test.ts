import { it, expect } from 'vitest';
import { cardCycle, taggedExpenses, plan, insights, reconcile, receiptTotal, type Ledger } from './plan';
import { escapeCell } from './csv';
import { fechaDelRecurrente, construirAgenda } from './agenda';
import { parseLocalDate } from './dates';
const now = parseLocalDate('2026-02-28');
const csv = 'fecha;importe;descripcion\n2026-02-28;-100,50;Taxi';
const tx = { ...reconcile(csv, 'a', 'Viaje', [])[0].row, id: '1', user_id: 'u' };
const base: Ledger = {
  accounts: [{ id: 'a', tipo: 'Banco', saldoInicial: 500, nombre: 'Demo', orden: 0, archivada: false }],
  transactions: [tx],
  debts: [],
  recurring: [],
};
it('separa préstamos, consumo y saldo proyectado', () => {
  const ledger: Ledger = {
    ...base,
    debts: [
      {
        id: 'd',
        tipo: 'me_deben',
        archivada: false,
        fecha_limite: now,
        persona: 'Demo',
        descripcion: '',
      },
    ],
    transactions: [{ ...tx, debt_id: 'd' }],
  };
  const model = plan(ledger, now, 3, 30);
  expect(model.net).toBe(500);
  expect(model.opening).toBe(399.5);
  expect(model.months[0].closing).toBe(470);
  expect(insights(ledger.transactions, now)).toEqual([]);
});
it('ajusta febrero sin duplicar una plantilla ya exigible', () => {
  const recurring: Ledger['recurring'] = [
    {
      id: 'r',
      tipo: 'Gasto',
      categoria: 'Viaje',
      importe: 50,
      dia_del_mes: 31,
      activo: true,
      ultima_generacion: null,
      account_id: 'a',
      descripcion: '',
    },
  ];
  expect(fechaDelRecurrente(31, now)).toEqual(now);
  expect(construirAgenda([], recurring, now).items).toHaveLength(0);
  expect(plan({ ...base, recurring }, now, 3, 0).months.map((m) => m.closing)).toEqual([
    399.5, 349.5, 299.5,
  ]);
});
it('arrastra vencidos y no trata transferencias como consumo', () => {
  const transactions = [
    { ...tx, estado_pago: 'Pendiente' as const, fecha: parseLocalDate('2025-12-01') },
    { ...tx, transfer_group: 'g' },
    { ...tx, tipo: 'Ingreso' as const, transfer_group: 'g' },
  ];
  expect(plan({ ...base, transactions }, now, 3, 0).low).toBe(399.5);
  expect(insights(transactions, now)).toEqual([]);
});
it('detecta coincidencias entre archivos y dentro del lote', () => {
  expect(reconcile(csv, 'a', 'Viaje', [tx])[0].possible).toBe(true);
  expect(reconcile(csv + '\n' + csv.split('\n')[1], 'b', 'Viaje', [tx]).map((r) => r.possible)).toEqual([
    false,
    true,
  ]);
});
it.each(['2026-02-30;-1;x', '2026-02-28;1.2.0;y', '2026-02-28;NaN;x'])('rechaza %s', (line) =>
  expect(() => reconcile(csv + '\n' + line, 'a', 'c', [])).toThrow(),
);
it.each(['=2+3', ' @SUM(A1)', '+1', '-12'])('protege %s', (s) => expect(escapeCell(s)).toBe("'" + s));
it('lee el total, no el subtotal', () => {
  expect(receiptTotal('SUBTOTAL 500')).toBeNull();
  expect(receiptTotal('TOTAL $ 1.230,50')).toBe(1230.5);
});
it('ubica corte y pago en meses de distinta duración', () => {
  const cycle = cardCycle(base.accounts[0], -300, [{ ...tx, estado_pago: 'Pendiente' }], 31, 5, now);
  expect(cycle.end).toEqual(now);
  expect(cycle.dueDate).toEqual(parseLocalDate('2026-03-05'));
  expect(cycle.pending).toBe(100.5);
  expect(cycle.owed).toBe(300);
});
it('evita sumar dos veces una misma etiqueta', () => {
  const groups = taggedExpenses(
    [
      { ...tx, descripcion: '#casa #Casa /taxi' },
      { ...tx, descripcion: '#casa', debt_id: 'd' },
    ],
    now,
  );
  expect(groups.get('#casa')).toBe(100.5);
  expect(groups.get('/taxi')).toBe(100.5);
});
