const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');

const migraciones = [
  ['07_identidad.sql', ['nexo_usuario','nexo_sesion','idx_nexo_sesion_vence'], `SELECT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.nexo_usuario') AND contype='f' AND confrelid=to_regclass('public.medico'))`],
  ['08_profesionales.sql', ['especialidad','medico_horario','idx_medico_especialidad'], `SELECT
    to_regprocedure('public.nexo_validar_horario_cita()') IS NOT NULL AND
    (SELECT count(*) FROM pg_trigger WHERE tgname='nexo_horario_cita' AND tgrelid IN
    (to_regclass('public.cita_ica'),to_regclass('public.cita_lima'),to_regclass('public.cita_arequipa'))) = 3`],
  ['09_historial.sql', ['atencion_medica','atencion_revision','idx_atencion_paciente_fecha'], `SELECT count(*)=3 FROM pg_constraint
    WHERE conrelid=to_regclass('public.atencion_medica') AND contype='f' AND confrelid IN
    (to_regclass('public.cita_ica'),to_regclass('public.cita_lima'),to_regclass('public.cita_arequipa'))`],
  ['10_auditoria.sql', ['nexo_auditoria','idx_auditoria_fecha'], `SELECT to_regprocedure('public.nexo_auditar_registro()') IS NOT NULL
    AND (SELECT count(*) FROM pg_trigger WHERE tgfoid=to_regprocedure('public.nexo_auditar_registro()') AND NOT tgisinternal)=11`],
  ['11_reportes.sql', ['idx_paciente_publico_creado'], `SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('public.paciente_publico') AND attname='creado_en' AND atthasdef AND NOT attisdropped)`],
  ['12_busqueda_pacientes.sql', ['idx_nexo_busqueda_paciente'], `SELECT EXISTS (SELECT 1 FROM pg_index
    WHERE indexrelid=to_regclass('public.idx_nexo_busqueda_paciente') AND indisvalid
    AND pg_get_indexdef(indexrelid) LIKE '%gin_trgm_ops%')`],
  ['13_especialidad_normalizada.sql', ['medico','especialidad'], `SELECT NOT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('public.medico') AND attname='especialidad' AND NOT attisdropped)
    AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.medico')
      AND conname='medico_id_especialidad_fkey' AND convalidated)`],
  ['14_especialidad_historica.sql', ['v_cita','atencion_medica'], `SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('public.v_cita') AND attname='id_especialidad_programada' AND NOT attisdropped)
    AND (SELECT count(*) FROM pg_trigger WHERE tgfoid=to_regprocedure('public.nexo_especialidad_programada()') AND NOT tgisinternal)=3
    AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgfoid=to_regprocedure('public.nexo_especialidad_atendida()')
      AND tgrelid=to_regclass('public.atencion_medica') AND NOT tgisinternal)
    AND (SELECT count(*) FROM pg_constraint WHERE conname IN ('cita_ica_id_especialidad_programada_fkey',
      'cita_lima_id_especialidad_programada_fkey','cita_arequipa_id_especialidad_programada_fkey',
      'atencion_medica_id_especialidad_atencion_fkey') AND convalidated)=4`]
];

async function evidencia(client, objetos, comprobacion) {
  const {rows:[base]}=await client.query(`SELECT bool_and(to_regclass('public.'||n) IS NOT NULL) AS existe
    FROM unnest($1::text[]) n`,[objetos]);
  if (!base.existe) return false;
  const {rows:[{verificada}]}=await client.query(`SELECT (${comprobacion}) AS verificada`);
  return verificada;
}

async function ejecutar() {
  const modo=process.argv[2] || '--status';
  if (!['--status','--apply','--adopt-observed'].includes(modo)) throw Error('Usa --status, --apply o --adopt-observed.');
  const lectura=modo==='--status';
  const conexion=process.env.NEXO_MIGRATION_DATABASE_URL || (lectura && require('dotenv').parse(fs.readFileSync('.env')).DATABASE_URL);
  if (!conexion) throw Error('Configura NEXO_MIGRATION_DATABASE_URL para la base autorizada.');
  const client=new Client({connectionString:conexion,connectionTimeoutMillis:12000});
  const raiz=path.resolve(__dirname,'../sql/migraciones');
  try {
    await client.connect();
    await client.query((lectura ? 'BEGIN READ ONLY' : 'BEGIN')+"; SET LOCAL search_path TO public; SET LOCAL lock_timeout='6s'; SET LOCAL statement_timeout='60s'");
    if (!lectura) await client.query(`SELECT pg_advisory_xact_lock(1200802);
      CREATE TABLE IF NOT EXISTS nexo_migracion (
        archivo text PRIMARY KEY, sha256 text NOT NULL CHECK (length(sha256)=64),
        metodo text NOT NULL CHECK (metodo IN ('ejecutada','verificada')),
        registrada_en timestamptz NOT NULL DEFAULT now()); REVOKE ALL ON nexo_migracion FROM PUBLIC`);
    if (!lectura && process.env.NEXO_MIGRATION_READER) {
      const {rows:[permiso]}=await client.query(`SELECT format('GRANT SELECT ON nexo_migracion TO %I',rolname) AS sql
        FROM pg_roles WHERE rolname=$1 AND NOT rolsuper`,[process.env.NEXO_MIGRATION_READER]);
      if (!permiso) throw Error('El rol de lectura no existe o tiene privilegios de superusuario.');
      await client.query(permiso.sql);
    }
    const {rows:[registro]}=await client.query(`SELECT to_regclass('public.nexo_migracion') IS NOT NULL AS existe,
      coalesce(has_table_privilege(to_regclass('public.nexo_migracion'),'SELECT'),false) AS puede_leer`);
    const anotadas=registro.puede_leer ? (await client.query('SELECT archivo,sha256,metodo FROM nexo_migracion')).rows : [];
    const resultados=[];
    for (const [archivo,objetos,comprobacion] of migraciones) {
      const original=fs.readFileSync(path.join(raiz,archivo),'utf8');
      const sha256=createHash('sha256').update(original.replace(/\r\n/g,'\n')).digest('hex');
      const previa=anotadas.find((r)=>r.archivo===archivo);
      let verificada=await evidencia(client,objetos,comprobacion);
      let metodo=previa?.metodo;
      if (previa && (!verificada || previa.sha256!==sha256)) throw Error('El archivo o esquema difiere de lo registrado en '+archivo+'.');
      if (!lectura && !previa && (modo==='--apply' || verificada)) {
        if (modo==='--apply') {
          if (verificada) throw Error('El esquema ya contiene '+archivo+'. Revisa --status y documenta la adopción.');
          const transaccion=/^\s*BEGIN;([\s\S]+)COMMIT;\s*$/i.exec(original);
          if (!transaccion) throw Error('Faltan delimitadores en '+archivo+'.');
          await client.query(transaccion[1]);
          verificada=await evidencia(client,objetos,comprobacion);
          metodo='ejecutada';
        } else {
          metodo='verificada';
        }
        if (!verificada) throw Error('No se pudo verificar '+archivo+'.');
        await client.query('INSERT INTO nexo_migracion(archivo,sha256,metodo) VALUES ($1,$2,$3)',[archivo,sha256,metodo]);
      }
      resultados.push({archivo,estado:metodo || (verificada
        ? (registro.existe && !registro.puede_leer ? 'observada sin acceso al registro' : 'observada sin registro') : 'sin verificar')});
    }
    await client.query('COMMIT');
    console.table(resultados);
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally { await client.end().catch(()=>{}); }
}

ejecutar().catch((error)=>{console.error(error.code || error.message);process.exitCode=1;});
