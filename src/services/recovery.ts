import { supabase } from '../lib/supabase';
import type { Json } from '../lib/database.types';

export type Change = { evento: number; accion: string; movimiento: string; instante: string };
export async function downloadData() {
  const { data, error } = await supabase.rpc('copia_financiera', {});
  if (error || !data) throw Error();
  return data;
}

export async function restoreMissing(archivo: Json) {
  const { data, error } = await supabase.rpc('copia_financiera', { archivo });
  if (
    error ||
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    typeof data.insertadas !== 'number'
  )
    throw Error();
  return data.insertadas;
}

export async function recentChanges() {
  const { data, error } = await supabase.rpc('historial_reciente', {});
  if (error || !Array.isArray(data)) throw Error();
  return data as Change[];
}
