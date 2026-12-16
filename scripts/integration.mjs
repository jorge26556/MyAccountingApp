import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const exec = (sql) => db.exec(sql);
const scalar = async (sql) => Object.values((await db.query(sql)).rows[0])[0];
const alice = '10000000-0000-4000-8000-000000000001';
const bob = '20000000-0000-4000-8000-000000000002';
try {
  await exec(`create role anon; create role authenticated; create role supabase_auth_admin;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid',true)::uuid $$;
    grant usage on schema auth to authenticated;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;`);
  for (const file of [
    'schema.sql',
    ...readdirSync('supabase')
      .filter((x) => /^\d.*sql$/.test(x))
      .sort(),
  ]) {
    await exec(readFileSync('supabase/' + file, 'utf8'));
    console.log(file, 'OK');
  }
  await exec(`insert into auth.users values ('${alice}','a@example.invalid','{}'),('${bob}','b@example.invalid','{}');
    update public.user_access set aprobado=true;
    set role authenticated; set test.uid='${alice}';
    insert into accounts(user_id,nombre,tipo) values(auth.uid(),'Demo','Banco');
    insert into transactions(user_id,fecha,tipo,categoria,importe,estado_pago,account_id)
      select auth.uid(),current_date,'Gasto','Demo',100,'Pagado',id from accounts;`);
  const id = await scalar('select id from accounts');
  await exec('create temp table backup as select copia_financiera() as data; delete from transactions');
  const restore = 'select copia_financiera(data) from backup';
  assert.equal((await scalar(restore)).insertadas, 1);
  assert.equal((await scalar(restore)).insertadas, 0);
  await exec('update transactions set importe=200');
  await assert.rejects(scalar(restore), /cambios posteriores/);
  assert.equal((await scalar('select historial_reciente()')).length, 4);
  await assert.rejects(exec('delete from historial_movimientos'), /permission denied/);
  await exec(
    "insert into recurring_transactions(user_id,tipo,categoria,importe,dia_del_mes) values(auth.uid(),'Gasto','Prueba',9,31)",
  );
  await assert.rejects(
    scalar("select count(*) from generar_mes('2026-02-28','00000000-0000-4000-8000-000000000001')"),
    /Enlace inválido/,
  );
  assert.equal(await scalar('select ultima_generacion from recurring_transactions'), null);
  const generate = (date) => scalar(`select count(*)::int from generar_mes('${date}','${id}')`);
  assert.equal(await generate('2026-02-27'), 0);
  assert.equal(await generate('2026-02-28'), 1);
  assert.equal(await generate('2026-02-28'), 0);
  await exec(`set test.uid='${bob}'`);
  assert.equal((await scalar('select historial_reciente()')).length, 0);
  assert.equal((await scalar('select copia_financiera()')).transactions.length, 0);
  await assert.rejects(scalar(restore), /incompatible/);
  await assert.rejects(
    exec(`insert into transactions(user_id,tipo,categoria,importe,estado_pago,account_id)
    values(auth.uid(),'Gasto','Demo',100,'Pagado','${id}')`),
    /Enlace inválido/,
  );
  await exec(
    "reset role; set test.uid='00000000-0000-4000-8000-000000000000'; update user_access set aprobado=false; set test.uid='20000000-0000-4000-8000-000000000002'; set role authenticated",
  );
  await assert.rejects(scalar('select copia_financiera()'), /Acceso denegado/);
  console.log('Integración, restauración y aislamiento OK');
} catch (e) {
  console.error(e.message, e.detail, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
