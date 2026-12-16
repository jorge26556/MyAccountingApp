-- Aplicar después de 010. No modifica filas existentes.
begin;
create index if not exists tx_historial_idx on public.transactions(user_id, fecha desc, created_at desc, id);

-- Una FK simple verifica existencia pero no propietario. Las comprobaciones
-- se ejecutan como el llamador, también en la restauración.
create or replace function public.validar_enlaces() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare r jsonb := to_jsonb(new);
begin
  if (r->>'account_id' is not null and not exists
      (select from public.accounts where id=(r->>'account_id')::uuid and user_id=new.user_id))
  or (r->>'debt_id' is not null and not exists
      (select from public.debts where id=(r->>'debt_id')::uuid and user_id=new.user_id))
  or (r->>'transaction_id' is not null and not exists
      (select from public.transactions where id=(r->>'transaction_id')::uuid and user_id=new.user_id))
  or (r->>'list_id' is not null and not exists
      (select from public.shopping_lists where id=(r->>'list_id')::uuid and user_id=new.user_id))
  then raise exception 'Enlace inválido'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['transactions','recurring_transactions','shopping_lists','shopping_items'] loop
    execute format('create or replace trigger validar_enlaces before insert or update on public.%I for each row execute function public.validar_enlaces()',t);
  end loop;
end $$;

create table if not exists public.historial_movimientos (
  evento bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  movimiento uuid not null, accion text not null, instante timestamptz not null default clock_timestamp()
);
create index if not exists historial_usuario_idx on public.historial_movimientos(user_id,evento desc);
alter table public.historial_movimientos enable row level security;
revoke all on public.historial_movimientos from public,anon,authenticated;
grant select on public.historial_movimientos to authenticated;
drop policy if exists historial_propio on public.historial_movimientos;
create policy historial_propio on public.historial_movimientos for select to authenticated
using (user_id=(select auth.uid()) and public.esta_aprobado());

create or replace function public.registrar_cambio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.historial_movimientos(user_id,movimiento,accion)
    select id,coalesce(new.id,old.id),tg_op from auth.users
    where id=coalesce(new.user_id,old.user_id);
  return null;
end $$;
revoke all on function public.registrar_cambio() from public,anon,authenticated;
create or replace trigger registrar_cambio after insert or update or delete on public.transactions
for each row execute function public.registrar_cambio();

create or replace function public.historial_reciente() returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(h order by evento desc),'[]'::jsonb) from
  (select evento, movimiento, accion, instante from public.historial_movimientos
   where user_id=auth.uid() order by evento desc limit 50) h
$$;

-- Lista cerrada, orden de dependencias. Sólo se reponen filas ausentes.
-- Un conflicto aborta toda la operación. No se ejecuta SQL del archivo.
create or replace function public.copia_financiera(archivo jsonb default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  uid uuid := auth.uid();
  resultado jsonb := jsonb_build_object('version',1,'usuario',uid);
  t text; filas jsonb; conflicto boolean; n int; total int := 0;
begin
  if uid is null or public.esta_aprobado() is not true then raise exception 'Acceso denegado'; end if;
  if archivo is not null and not (archivo @> resultado) then raise exception 'Copia incompatible'; end if;
  foreach t in array array['accounts','categories','budgets','savings_goals','debts',
    'recurring_transactions','transactions','shopping_lists','shopping_items'] loop
    if archivo is null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x) order by id),''[]''::jsonb)
        from public.%I x where user_id=$1',t) into filas using uid;
      resultado := resultado || jsonb_build_object(t,filas);
    else
      filas := archivo->t;
      if jsonb_typeof(filas) is distinct from 'array' or exists
        (select from jsonb_array_elements(filas) f where f->>'user_id' is distinct from uid::text
          or f->>'id' is null or (t='transactions' and f->>'recibo_path' is not null
          and split_part(f->>'recibo_path','/',1) <> uid::text))
      then raise exception 'Contenido inválido'; end if;
      execute format('select exists(select from jsonb_array_elements($1) f
        join public.%I x on x.id=(f->>''id'')::uuid where f <> to_jsonb(x))',t)
        into conflicto using filas;
      if conflicto then raise exception 'Hay cambios posteriores en %',t; end if;
      execute format('insert into public.%1$I select r.* from jsonb_populate_recordset(null::public.%1$I,$1) r
        where not exists(select from public.%1$I x where x.id=r.id)',t)
        using filas;
      get diagnostics n = row_count;
      total := total+n;
    end if;
  end loop;
  if archivo is null then return resultado; end if;
  return jsonb_build_object('insertadas',total);
end $$;
revoke all on function public.copia_financiera(jsonb), public.historial_reciente() from public,anon;
grant execute on function public.copia_financiera(jsonb), public.historial_reciente() to authenticated;
commit;
