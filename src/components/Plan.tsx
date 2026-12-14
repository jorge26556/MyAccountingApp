import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Download, Sun, Moon, ChartNoAxesCombined } from 'lucide-react';
import { type Ledger, type Entry, plan, insights } from '../lib/plan';
import { today, toDateString, toMonthKey, addMonths } from '../lib/dates';
import { formatCurrency as money } from '../lib/format';
import { esNeutro } from '../lib/accounts';
import { Bank, Converter, Receipt } from './Tools';
import type { SavingsGoal, Account, Transaction } from '../types';
import { fechaDelRecurrente } from '../lib/agenda';
import './plan.css';

export function PlanLink({ count, demo }: { count: number; demo?: boolean }) {
  const [light, change] = useState(document.documentElement.dataset.theme === 'light');
  return (
    <div className="planLink">
      {demo ? (
        <span>Solo datos ficticios · Recarga para reiniciar</span>
      ) : (
        <Link to="/plan">
          <ChartNoAxesCombined size={20} /> Plan financiero {count > 0 && <span>{count} urgentes</span>}
          <ArrowUpRight size={17} />
        </Link>
      )}
      <button
        aria-label={light ? 'Activar tema oscuro' : 'Activar tema claro'}
        onClick={() => {
          const theme = light ? 'dark' : 'light';
          document.documentElement.dataset.theme = theme;
          change(!light);
          try {
            localStorage.setItem('theme', theme);
          } catch {
            /* sesión privada */
          }
        }}
      >
        {light ? <Moon size={18} /> : <Sun size={18} />}
      </button>
    </div>
  );
}

function Card({
  account,
  balance,
  transactions,
}: {
  account: Account;
  balance: number;
  transactions: Transaction[];
}) {
  const [limit, setLimit] = useState(''),
    [cut, setCut] = useState('15'),
    [due, setDue] = useState('5');
  const now = today();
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
  return (
    <article className="tool">
      <h3>{account.nombre}</h3>
      <p>Deuda registrada · {money(owed)}</p>
      <label>
        Cupo COP
        <input type="number" min="1" value={limit} onChange={(e) => setLimit(e.target.value)} />
      </label>
      {+limit > 0 && (
        <p>
          Uso {((owed / +limit) * 100).toFixed(1)} % · Libre {money(+limit - owed)}
        </p>
      )}
      {['Día de corte', 'Día de pago'].map((label, i) => (
        <label key={label}>
          {label}
          <select value={i ? due : cut} onChange={(e) => (i ? setDue : setCut)(e.target.value)}>
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </label>
      ))}
      <p>
        Corte {toDateString(end)} · Pago {toDateString(dueDate)}
      </p>
      <p>Gastos pendientes hasta el corte · {money(pending)}</p>
    </article>
  );
}

function Goal({ goal }: { goal: SavingsGoal }) {
  const [months, term] = useState('12'),
    [saved, save] = useState('');
  return (
    <article className="tool">
      <h3>
        {goal.name} · {money(goal.amount)}
      </h3>
      <label>
        Ya reservado en COP
        <input type="number" min="0" value={saved} onChange={(e) => save(e.target.value)} />
      </label>
      <label>
        Meses restantes
        <input min="1" max="600" type="number" value={months} onChange={(e) => term(e.target.value)} />
      </label>
      {+months > 0 && +months <= 600 && Number.isInteger(+months) && +saved >= 0 && (
        <p>
          Aporte mensual · {money(Math.ceil(Math.max(0, goal.amount - Number(saved)) / Number(months)))}
        </p>
      )}
    </article>
  );
}

type Props = Ledger & {
  goals: SavingsGoal[];
  categories: string[];
  onImport: (rows: Entry[]) => Promise<number>;
  demo?: boolean;
};
export default function Plan({
  transactions,
  accounts,
  debts,
  recurring,
  goals,
  categories,
  onImport,
  demo,
}: Props) {
  const [tab, select] = useState('Flujo'),
    [horizon, period] = useState(6),
    [extra, simulate] = useState(''),
    [people, split] = useState('2');
  const now = useMemo(() => today(), []);
  const model = useMemo(
    () => plan({ accounts, transactions, debts, recurring }, now, horizon, Math.max(0, +extra)),
    [accounts, transactions, debts, recurring, now, horizon, extra],
  );
  const { opening, net, low, lowDate, months, balances, agenda } = model;
  const expenses = useMemo(() => insights(transactions, now), [transactions, now]);
  const max = Math.max(1, ...months.map((m) => Math.abs(m.closing)));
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
  const shared = groups.get('#compartido') ?? 0;
  function exportReport() {
    const csv = [
      'mes,cambio_cop,cierre_cop',
      ...months.map((m) => [m.month, m.change, m.closing].join(',')),
    ].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'flujo-' + toDateString(now) + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="plan">
      <div className="planHead">
        <div>
          <small>PLAN FINANCIERO / COP</small>
          <h2>Tu horizonte</h2>
        </div>
        <button onClick={exportReport}>
          <Download size={16} /> Exportar flujo
        </button>
      </div>
      <div className="planGrid">
        {[
          ['Patrimonio registrado', net],
          ['Saldo en cuentas', opening],
          ['Mínimo proyectado', low],
        ].map(([title, amount]) => (
          <article key={title}>
            <p>{title}</p>
            <strong>{money(+amount)}</strong>
          </article>
        ))}
      </div>
      <p>
        El patrimonio suma saldos, incluidas tarjetas, y préstamos por cobrar, menos préstamos por pagar.{' '}
        {transactions.some((t) => !t.account_id) &&
          'Hay movimientos sin cuenta. El saldo puede estar incompleto.'}
      </p>
      <nav aria-label="Secciones del plan">
        {['Flujo', 'Gastos', 'Tarjetas y metas', 'Extractos', 'Avisos'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </nav>
      {tab === 'Flujo' && (
        <article>
          <div className="planHead">
            <h3>Saldo al cierre</h3>
            <label>
              Horizonte
              <select value={horizon} onChange={(e) => period(+e.target.value)}>
                {[3, 6, 12].map((m) => (
                  <option key={m} value={m}>
                    {m} meses
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="bars">
            {months.map((m) => (
              <div key={m.month}>
                <span>{m.month}</span>
                <div>
                  <i
                    style={{
                      width: (Math.abs(m.closing) * 100) / max + '%',
                      background: m.closing < 0 ? 'var(--danger)' : undefined,
                    }}
                  />
                </div>
                <b>{money(m.closing)}</b>
              </div>
            ))}
          </div>
          <label>
            Simular un gasto hoy (COP)
            <input
              type="number"
              min="0"
              placeholder="0"
              value={extra}
              onChange={(e) => simulate(e.target.value)}
            />
          </label>
          <p role="status">
            Mínimo de {money(low)} el {lowDate}. Incluye pendientes, recurrentes y deudas con fecha. Lo
            vencido se aplica hoy. No estima gastos variables futuros.
          </p>
        </article>
      )}
      {tab === 'Gastos' && (
        <div className="planGrid">
          <article>
            <h3>Gastos al día {now.getDate()}</h3>
            <p>Pagado y variación frente al mismo tramo del mes anterior.</p>
            {!expenses.length && <p>Sin gastos en ambos períodos.</p>}
            {expenses.map((g) => (
              <p key={g.category}>
                <b>{g.category}</b> · {money(g.current)} ({g.difference > 0 ? '+' : ''}
                {money(g.difference)})
              </p>
            ))}
          </article>
          <article>
            <h3>Etiquetas y subcategorías</h3>
            <p>
              Escribe #viaje o /taxi en la descripción. Cada grupo suma sus gastos del mes de forma
              independiente.
            </p>
            {Array.from(groups, ([k, v]) => (
              <p key={k}>
                {k} · {money(v)}
              </p>
            ))}
          </article>
          <article>
            <h3>Reparto del mes</h3>
            <p>#compartido · {money(shared)}</p>
            <label>
              Personas
              <input type="number" min="2" value={people} onChange={(e) => split(e.target.value)} />
            </label>
            {+people >= 2 && Number.isInteger(+people) && <p>Por persona ≈ {money(shared / +people)}</p>}
            <p>Estimación privada, sin enviar datos ni crear deudas.</p>
          </article>
        </div>
      )}
      {tab === 'Tarjetas y metas' && (
        <>
          <p>
            Simulación temporal. Verifica fechas y montos con el emisor. No incluye intereses ni modifica
            tus metas.
          </p>
          <div className="planGrid">
            {balances
              .filter((b) => b.cuenta.tipo === 'Tarjeta')
              .map((b) => (
                <Card
                  key={b.cuenta.id}
                  account={b.cuenta}
                  balance={b.saldo}
                  transactions={transactions}
                />
              ))}
            {goals.map((g) => (
              <Goal key={g.id} goal={g} />
            ))}
            <article>
              Crea cuentas de tipo Tarjeta y metas desde Configuración para simularlas aquí.
            </article>
          </div>
        </>
      )}
      {tab === 'Extractos' && (
        <article>
          <Bank {...{ transactions, accounts, categories, onImport }} />
          <Converter />
          {demo && (
            <Receipt
              apply={(amount) => {
                simulate(amount);
                select('Flujo');
              }}
            />
          )}
        </article>
      )}
      {tab === 'Avisos' && (
        <article>
          <h3>Próximos siete días y vencidos</h3>
          {low < 0 && <p>Saldo negativo previsto · {lowDate}</p>}
          {!agenda.urgentes.length && <p>No hay compromisos urgentes.</p>}
          {agenda.urgentes.map((i) => (
            <p key={i.key}>
              {toDateString(i.fecha)} · {i.descripcion || i.categoria} · {i.tipo} {money(i.importe)}
            </p>
          ))}
          {!demo && <Link to="/">Gestionar en la agenda</Link>}
        </article>
      )}
    </div>
  );
}
