begin;
-- La fecha local conserva la semántica del cliente. La fila se bloquea al
-- actualizar y el marcador se revierte si el asiento no se puede insertar.
create or replace function public.generar_mes(dia date, predeterminada uuid)
returns setof public.transactions
language sql security invoker set search_path='' as $$
  with periodo as (
    select date_trunc('month', dia::timestamp)::date inicio,
           (date_trunc('month', dia::timestamp) + interval '1 month - 1 day')::date fin
  ), pendientes as (
    update public.recurring_transactions r
       set ultima_generacion=p.inicio
      from periodo p
     where r.user_id=auth.uid() and public.esta_aprobado() and r.activo
       and (r.ultima_generacion is null or r.ultima_generacion<p.inicio)
       and least(p.fin,p.inicio+(r.dia_del_mes-1))<=dia
    returning r.*,least(p.fin,p.inicio+(r.dia_del_mes-1)) fecha
  )
  insert into public.transactions(user_id,fecha,tipo,categoria,importe,estado_pago,account_id,descripcion)
  select user_id,fecha,tipo,categoria,importe,'Pagado',coalesce(account_id,predeterminada),descripcion
    from pendientes
  returning *;
$$;
revoke all on function public.generar_mes(date,uuid) from public,anon;
grant execute on function public.generar_mes(date,uuid) to authenticated;
commit;
