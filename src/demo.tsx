import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import './index.css';
import './mobile.css';
import Plan, { PlanLink } from './components/Plan';
import type { Ledger } from './lib/plan';
import { today } from './lib/dates';
const ledger: Ledger = {
  accounts: [
    { id: 'a', nombre: 'Cuenta demo', saldoInicial: 3200000, tipo: 'Banco', archivada: false, orden: 1 },
    {
      id: 'b',
      nombre: 'Tarjeta demo',
      saldoInicial: -420000,
      tipo: 'Tarjeta',
      archivada: false,
      orden: 2,
    },
  ],
  transactions: [
    {
      id: '1',
      user_id: 'demo',
      importe: 64000,
      estado_pago: 'Pagado',
      tipo: 'Gasto',
      categoria: 'Hogar',
      fecha: today(),
      descripcion: 'Cena #compartido /comida',
      account_id: 'a',
      compra_id: null,
      cuota_numero: null,
      cuota_total: null,
      debt_id: null,
      recibo_path: null,
      transfer_group: null,
    },
  ],
  debts: [],

  recurring: [
    {
      id: 'income',
      tipo: 'Ingreso',
      importe: 790000,
      dia_del_mes: 15,
      activo: true,
      ultima_generacion: null,
      categoria: 'Trabajo',
      descripcion: 'Honorarios',
      account_id: 'a',
    },
    {
      id: 'rent',
      tipo: 'Gasto',
      importe: 850000,
      dia_del_mes: 25,
      activo: true,
      ultima_generacion: null,
      categoria: 'Hogar',
      descripcion: 'Arriendo',
      account_id: 'a',
    },
  ],
};
export function Demo() {
  const [transactions, update] = useState(ledger.transactions);
  return (
    <MemoryRouter>
      <main style={{ width: 'min(1100px,94%)', margin: '24px auto' }}>
        <b>MyAccountingApp · Entorno de prueba</b>
        <PlanLink demo count={0} />
        <Plan
          {...ledger}
          demo
          transactions={transactions}
          goals={[{ id: 'g', name: 'Viaje', amount: 2400000 }]}
          categories={['Hogar', 'Transporte']}
          onImport={async (rows) => {
            update((old) => [
              ...old,
              ...rows.map((r) => ({ ...r, user_id: 'demo', id: crypto.randomUUID() })),
            ]);
            return rows.length;
          }}
        />
      </main>
    </MemoryRouter>
  );
}
createRoot(document.getElementById('root')!).render(<Demo />);
