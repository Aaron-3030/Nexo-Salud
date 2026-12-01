const { readFileSync } = require('node:fs');
const { Client } = require('pg');
const { parse } = require('dotenv');

const catalogos = {
  esquemas: `SELECT nspname AS objeto FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname<>'information_schema'`,
  relaciones: `SELECT c.relname AS objeto,c.relkind AS tipo FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','v','S','p','m','f')`,
  columnas: `SELECT c.relname||'.'||a.attname AS objeto, format_type(a.atttypid,a.atttypmod) AS tipo,
    a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid) AS expresion
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relkind IN ('r','v','p','m') AND a.attnum>0 AND NOT a.attisdropped`,
  restricciones: `SELECT c.relname||'.'||x.conname AS objeto,x.contype,x.convalidated,pg_get_constraintdef(x.oid) AS detalle
    FROM pg_constraint x JOIN pg_class c ON c.oid=x.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`,
  vistas: `SELECT c.relname AS objeto,pg_get_viewdef(c.oid) AS detalle FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('v','m')`,
  funciones: `SELECT p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS objeto,pg_get_functiondef(p.oid) AS detalle
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p')
    AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')`,
  triggers: `SELECT c.relname||'.'||t.tgname AS objeto,pg_get_triggerdef(t.oid) AS detalle,t.tgenabled
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND NOT t.tgisinternal`,
  secuencias: `SELECT c.relname AS objeto,format_type(s.seqtypid,NULL) AS tipo,s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle
    FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`,
  indices: `SELECT c.relname AS objeto,pg_get_indexdef(i.indexrelid) AS detalle
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`,
  extensiones: `SELECT e.extname AS objeto,e.extversion,n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace`,
  permisos: `SELECT c.relname AS objeto, has_table_privilege(c.oid,'SELECT') AS lee,has_table_privilege(c.oid,'INSERT') AS inserta,
    has_table_privilege(c.oid,'UPDATE') AS modifica,has_table_privilege(c.oid,'DELETE') AS borra
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','v','p')`
};

async function inventario(conexion) {
  const bd=new Client({connectionString:conexion,connectionTimeoutMillis:15000});
  try {
    await bd.connect();
    await bd.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL search_path TO public; SET LOCAL statement_timeout='15s'");
    const {rows:[{version}]}=await bd.query("SELECT current_setting('server_version') AS version");
    const inventario={version};
    for (const [categoria,sql] of Object.entries(catalogos)) inventario[categoria]=(await bd.query(sql)).rows;
    const {rows:[{puede_leer}]}=await bd.query("SELECT coalesce(has_table_privilege(to_regclass('public.nexo_migracion'),'SELECT'),false) AS puede_leer");
    inventario.migraciones=puede_leer?(await bd.query('SELECT archivo AS objeto,metodo,sha256 FROM nexo_migracion')).rows:[];
    await bd.query('COMMIT');
    return inventario;
  } finally { await bd.end().catch(()=>{}); }
}

function comparar(neon,local) {
  const diferencia={version:{neon:neon.version,local:local.version}};
  for (const categoria of [...Object.keys(catalogos),'migraciones']) {
    const mapa=(datos)=>new Map(datos[categoria].map(({objeto,...meta})=>[objeto,JSON.stringify(meta)]));
    const n=mapa(neon),l=mapa(local);
    const ordenar=(a)=>a.sort((x,y)=>x.localeCompare(y));
    diferencia[categoria]={total_neon:n.size,total_local:l.size,
      solo_neon:ordenar([...n.keys()].filter((k)=>!l.has(k))),solo_local:ordenar([...l.keys()].filter((k)=>!n.has(k))),
      distintas:ordenar([...n.keys()].filter((k)=>l.has(k)&&l.get(k)!==n.get(k)))};
  }
  return diferencia;
}

async function ejecutar() {
  const principal=process.env.NEXO_COMPARACION_URL || parse(readFileSync('.env')).DATABASE_URL;
  const local=process.env.NEXO_COMPARACION_LOCAL_URL;
  if (!principal || !local) throw Error('Configura NEXO_COMPARACION_LOCAL_URL para una base local preparada.');
  const url=new URL(local);
  if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.search) throw Error('La comparación auxiliar requiere PostgreSQL local.');
  const [neon,pruebas]=await Promise.all([inventario(principal),inventario(local)]);
  console.log(JSON.stringify(comparar(neon,pruebas),null,2));
}

if (require.main===module) ejecutar().catch((error)=>{console.error(error.code||error.message);process.exitCode=1;});
module.exports={inventario,comparar};
