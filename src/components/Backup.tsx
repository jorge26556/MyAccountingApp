import { useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Json } from '../lib/database.types';
import { today, toDateString } from '../lib/dates';

type Change = { evento: number; accion: string; movimiento: string; instante: string };
export default function Backup() {
  const [status, msg] = useState(''),
    [busy, wait] = useState(false),
    [history, setHistory] = useState<Change[]>([]);
  async function run(task: () => Promise<void>) {
    wait(true);
    msg('');
    try {
      await task();
    } catch {
      msg('No se completó la operación. Verifica conexión, migración 011, propietario y conflictos.');
    } finally {
      wait(false);
    }
  }
  async function backup() {
    const { data, error } = await supabase.rpc('copia_financiera', {});
    if (error || !data) throw Error();
    const link = document.createElement('a');
    link.download = 'finanzas-' + toDateString(today()) + '.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function restore(file: File) {
    if (file.size > 10000000) return msg('Máximo 10 MB.');
    const archivo: Json = JSON.parse(await file.text());
    if (!archivo || typeof archivo !== 'object' || Array.isArray(archivo) || archivo.version !== 1)
      throw Error();
    if (
      !confirm(
        '¿Reponer registros ausentes desde esta copia de confianza? Se cancelará todo si hay conflictos.',
      )
    )
      return;
    const { data, error } = await supabase.rpc('copia_financiera', { archivo });
    if (error) throw Error();
    msg(
      'Registros repuestos: ' +
        (data as { insertadas: number }).insertadas +
        '. Actualiza la página para verlos.',
    );
  }
  async function changes() {
    const { data, error } = await supabase.rpc('historial_reciente', {});
    if (error || !Array.isArray(data)) throw Error();
    setHistory(data as Change[]);
    if (!data.length) msg('Sin cambios registrados.');
  }
  return (
    <section className="tool">
      <h3>Recuperación e historial</h3>
      <p>
        Requiere migración 011. La copia JSON contiene tus datos sincronizados sin cifrar. Guárdala en un
        lugar privado. Excluye fotos, perfil y cambios locales pendientes.
      </p>
      <button disabled={busy} onClick={() => run(backup)}>
        Descargar copia
      </button>
      <label>
        Restaurar solo registros ausentes en esta cuenta
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void run(() => restore(f));
          }}
        />
      </label>
      <button disabled={busy} onClick={() => run(changes)}>
        Últimos 50 cambios
      </button>
      <p role="status">{status}</p>
      {history.map((h) => (
        <p key={h.evento}>
          {new Date(h.instante).toLocaleString('es-CO')} ·{' '}
          {({ INSERT: 'Alta', UPDATE: 'Edición', DELETE: 'Baja' } as Record<string, string>)[h.accion]} ·{' '}
          {h.movimiento.slice(0, 8)}
        </p>
      ))}
    </section>
  );
}
