import { useState } from 'react';
import { formatCurrency as money } from '../lib/format';
import { reconcile, receiptTotal, type Entry } from '../lib/plan';
import { toDateString } from '../lib/dates';
import type { Account, Transaction } from '../types';

export function Receipt({ apply }: { apply: (amount: string) => void }) {
  const [message, msg] = useState(''),
    [busy, wait] = useState(false),
    [total, suggest] = useState<number | null>(null);
  async function read(file: File) {
    suggest(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 6000000)
      return msg('Elige JPG, PNG o WebP de hasta 6 MB.');
    wait(true);
    msg('Leyendo en este dispositivo…');
    try {
      const { createWorker } = await import('tesseract.js');
      const base = location.origin + '/assets/ocr/';
      const worker = await createWorker('spa', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'tesseract-core-lstm.wasm.js',
        langPath: base + 'es',
        workerBlobURL: false,
        errorHandler: () => msg('No se pudo leer el recibo.'),
      });
      try {
        const amount = receiptTotal((await worker.recognize(file)).data.text);
        suggest(amount);
        msg(amount ? 'Verifica el valor antes de usarlo.' : 'No se identificó el total.');
      } finally {
        await worker.terminate();
      }
    } catch {
      msg('Lectura no disponible. Introduce el valor manualmente.');
    } finally {
      wait(false);
    }
  }
  return (
    <details className="tool">
      <summary>Leer total de un recibo</summary>
      <label>
        Foto local · hasta 6 MB
        <input
          type="file"
          disabled={busy}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void read(f);
            e.target.value = '';
          }}
        />
      </label>
      <p role="status">{message}</p>
      {total !== null && (
        <button
          type="button"
          onClick={() => {
            apply(String(total));
            suggest(null);
            msg('Importe aplicado');
          }}
        >
          Usar {total.toLocaleString('es-CO')} COP
        </button>
      )}
    </details>
  );
}

export function Bank({
  transactions,
  accounts,
  categories,
  onImport,
}: {
  transactions: Transaction[];
  accounts: Account[];
  categories: string[];
  onImport: (rows: Entry[]) => Promise<number>;
}) {
  const [account, choose] = useState(''),
    [category, select] = useState(''),
    [csv, load] = useState(''),
    [message, msg] = useState(''),
    [busy, wait] = useState(false);
  const [selection, mark] = useState<number[]>([]);
  let rows: ReturnType<typeof reconcile> = [];
  let error = '';
  try {
    if (csv) rows = reconcile(csv, account, category, transactions);
  } catch (e) {
    error = (e as Error).message;
  }
  async function submit() {
    wait(true);
    try {
      const entries = rows.filter((x, i) => selection.includes(i) && !x.possible).map((x) => x.row);
      if (!entries.length) return;
      const count = await onImport(entries);
      msg(count + ' movimientos importados');
      load('');
      mark([]);
    } catch {
      msg('No se pudo confirmar la importación. Actualiza antes de reintentar.');
      mark([]);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="tool">
      <h3>Conciliar extracto</h3>
      <p>
        CSV en COP · fecha;importe;descripcion
        <br />
        2026-12-01;-24000;Mercado
      </p>
      <p>
        Usa negativos para gastos. Omite transferencias, préstamos y pagos de tarjeta. Bloqueamos
        posibles coincidencias por cuenta, fecha, sentido e importe.
      </p>
      <fieldset disabled={busy}>
        <label>
          Cuenta
          <select
            value={account}
            onChange={(e) => {
              choose(e.target.value);
              mark([]);
            }}
          >
            <option value="">Selecciona</option>
            {accounts
              .filter((a) => !a.archivada)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
          </select>
        </label>
        <label>
          Categoría del lote
          <select
            value={category}
            onChange={(e) => {
              select(e.target.value);
              mark([]);
            }}
          >
            <option value="">Selecciona</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Archivo de hasta 500 filas
          <input
            type="file"
            accept=".csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              mark([]);
              load('');
              msg('');
              if (!f) return;
              if (f.size > 500000) return msg('Máximo 500 KB');
              try {
                load(await f.text());
              } catch {
                msg('No se pudo abrir');
              }
            }}
          />
        </label>
        {rows.map(({ row, possible }, i) => (
          <label key={i}>
            <input
              type="checkbox"
              disabled={possible}
              checked={!possible && selection.includes(i)}
              onChange={(e) =>
                mark(e.target.checked ? [...selection, i] : selection.filter((j) => j !== i))
              }
            />{' '}
            {toDateString(row.fecha)} · {row.descripcion} · {row.tipo} {money(row.importe)}{' '}
            {possible && '· Revisar coincidencia'}
          </label>
        ))}
        <button disabled={!rows.length || !selection.length} onClick={submit}>
          Importar seleccionados ({selection.length})
        </button>
      </fieldset>
      <p role="status">{error || message}</p>
    </section>
  );
}

export function Converter({ apply }: { apply?: (amount: string) => void }) {
  const [unit, setUnit] = useState('USD'),
    [value, setValue] = useState(''),
    [rate, setRate] = useState('');
  const result = Math.round(Number(value) * Number(rate) * 100) / 100;
  return (
    <details className="tool">
      <summary>Convertir a COP</summary>
      <label>
        Moneda
        <select
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value);
            setRate('');
          }}
        >
          {['USD', 'EUR', 'GBP', 'MXN', 'PEN', 'BRL', 'CAD', 'CLP'].map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </label>
      <label>
        Importe en {unit}
        <input
          type="number"
          min="0"
          step="any"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <label>
        COP por 1 {unit} · tasa manual
        <input type="number" min="0" step="any" value={rate} onChange={(e) => setRate(e.target.value)} />
      </label>
      {Number(value) > 0 && Number(rate) > 0 && result > 0 && Number.isFinite(result) && (
        <p>
          {result.toLocaleString('es-CO')} COP{' '}
          {apply && (
            <button type="button" onClick={() => apply(String(result))}>
              Usar en el movimiento
            </button>
          )}
        </p>
      )}
    </details>
  );
}
