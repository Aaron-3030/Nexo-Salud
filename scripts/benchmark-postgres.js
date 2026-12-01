const { Pool } = require('pg');
const { readFile, writeFile } = require('node:fs/promises');
const { randomBytes } = require('node:crypto');
const path = require('node:path');

const archivos = ['01_esquema_origen.sql','02_datos_prueba.sql','03_fragmentos.sql','06_optimizaciones.sql',
  'migraciones/07_identidad.sql','migraciones/08_profesionales.sql','migraciones/09_historial.sql',
  'migraciones/10_auditoria.sql','migraciones/11_reportes.sql','datos/horarios_demo.sql'];
const sedes = [['cita_ica',1,1],['cita_lima',2,4],['cita_arequipa',3,7]];
const indices = [
  ['idx_nexo_busqueda_paciente', "CREATE INDEX idx_nexo_busqueda_paciente ON paciente_publico USING gin (lower(nombres || ' ' || apellidos) gin_trgm_ops)"],
  ...sedes.map(([tabla]) => [`idx_nexo_${tabla}_agenda`, `CREATE INDEX idx_nexo_${tabla}_agenda ON ${tabla}(id_medico,fecha_hora DESC,id_cita DESC)`])
];
const consultas = {
  busqueda: ["SELECT id_paciente,nombres,apellidos FROM paciente_publico WHERE lower(nombres || ' ' || apellidos) LIKE lower($1) ESCAPE '!' ORDER BY id_paciente LIMIT 26", ['%objetivo unico%']],
  citas_sede: ["SELECT id_cita,fecha_hora,estado FROM cita_ica WHERE id_medico=$1 AND fecha_hora >= $2::date ORDER BY fecha_hora DESC,id_cita DESC LIMIT 26", [1,'2027-01-06']],
  disponibilidad: [`WITH posibles AS (
    SELECT $1::date+make_interval(mins=>m) AS inicio FROM generate_series(480,1050,30) m
    ) SELECT inicio FROM posibles p WHERE NOT EXISTS (
      SELECT 1 FROM cita_ica c WHERE c.id_medico=1 AND c.estado<>'CANCELADA'
      AND c.fecha_hora<p.inicio+interval '30 min' AND c.fecha_hora+interval '30 min'>p.inicio
    ) ORDER BY inicio`, ['2027-01-07']],
  reconstruccion: ['SELECT id_paciente,nombres,dni FROM v_paciente WHERE id_paciente >= $1 ORDER BY id_paciente LIMIT 26', [100040]],
  consolidacion: ['SELECT id_cita,id_sede,fecha_hora FROM v_cita WHERE fecha_hora >= $1::date ORDER BY fecha_hora DESC,id_cita DESC LIMIT 26', ['2027-01-06']],
  historial: ['SELECT id_atencion,fecha_hora FROM atencion_medica WHERE id_paciente=$1 ORDER BY fecha_hora DESC,id_atencion DESC LIMIT 26', [100006]],
  reporte: ["SELECT id_sede,count(*) FROM v_cita WHERE fecha_hora >= $1::date AND fecha_hora < $2::date GROUP BY id_sede", ['2027-01-07','2027-01-10']],
  actividad: ['SELECT id_evento,entidad FROM nexo_auditoria WHERE id_sede=$1 ORDER BY id_evento DESC LIMIT 50', [1]]
};

async function sembrar(bd, desde, hasta) {
  const params=[desde,hasta];
  await bd.query(`
    INSERT INTO paciente_publico(id_paciente,nombres,apellidos,fecha_nacimiento,sexo,id_sede_registro)
    SELECT 100000+i,'Paciente '||i,CASE WHEN i%1000=0 THEN 'Objetivo unico' ELSE 'Sintetico' END,
      '1990-01-01','F',(i%3)+1 FROM generate_series($1::integer,$2::integer) i
  `,params);
  await bd.query("INSERT INTO paciente_sensible(id_paciente,dni) SELECT 100000+i,lpad((80000000+i)::text,8,'0') FROM generate_series($1::int,$2::int) i",params);
  for (const [tabla,sede,medico] of sedes) {
    await bd.query(`
      INSERT INTO ${tabla}(id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado)
      SELECT 200000+i,100000+i,${medico},${sede},timestamp '2027-01-04 08:00'+i*interval '12 minutes','Prueba',
        CASE WHEN i%10=0 THEN 'CANCELADA' ELSE 'ATENDIDA' END
      FROM generate_series($1::int,$2::int) i WHERE (i%3)+1=${sede}
    `,params);
  }
  await bd.query(`
    INSERT INTO atencion_medica(id_cita,id_paciente,id_medico,id_sede,registrado_por,fecha_hora,motivo,diagnostico)
    SELECT id_cita,id_paciente,id_medico,id_sede,
      (SELECT id_usuario FROM nexo_usuario WHERE usuario='bench'),fecha_hora,motivo,'Dato ficticio'
    FROM cita_ica WHERE id_cita BETWEEN 200000+$1 AND 200000+$2 AND id_cita%2=0 AND estado='ATENDIDA'
  `,params);
  await bd.query('ANALYZE');
}

function nodos(plan) {
  return [plan,...(plan.Plans || []).flatMap(nodos)];
}

async function medir(bd, sql, parametros) {
  const muestras=[];
  for (let i=0;i<8;i++) {
    const {rows}=await bd.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+sql,parametros);
    if (i) muestras.push(rows[0]['QUERY PLAN'][0]);
  }
  const mediana=(campo) => muestras.map((r) => r[campo]).sort((a,b) => a-b)[3];
  const central=[...muestras].sort((a,b) => a['Execution Time']-b['Execution Time'])[3].Plan;
  const partes=nodos(central);
  return {
    planificacion_ms:mediana('Planning Time'),ejecucion_ms:mediana('Execution Time'),
    filas_estimadas:central['Plan Rows'],filas_reales:central['Actual Rows'],
    bloques_hit:central['Shared Hit Blocks'],bloques_read:central['Shared Read Blocks'],
    nodos:[...new Set(partes.map((p) => p['Node Type']))],
    indices:[...new Set(partes.flatMap((p) => p['Index Name'] || []))]
  };
}

async function medirConsolidacion(bd,salida,ambiente) {
  const { CONSULTA_PROXIMA,consultaReporte }=require('../src/repositories/reporte.repository');
  for(const archivo of ['12_busqueda_pacientes.sql','13_especialidad_normalizada.sql','14_especialidad_historica.sql']) {
    await bd.query(await readFile(path.join(__dirname,'../sql/migraciones',archivo),'utf8'));
  }
  for(const [tabla,sede,medico] of sedes) {
    await bd.query(`INSERT INTO ${tabla}(id_paciente,id_medico,id_sede,fecha_hora,motivo)
      SELECT min(id_paciente),$1,$2,timestamp '2035-07-02 08:00','Reserva sintética'
      FROM paciente_publico WHERE id_sede_registro=$2`,[medico,sede]);
  }
  const candidatos=sedes.map(([tabla])=>[`idx_medicion_${tabla}_proxima`,
    `CREATE INDEX idx_medicion_${tabla}_proxima ON ${tabla}(fecha_hora,id_cita) WHERE estado='PROGRAMADA'`]);
  const resultados=[];
  let anterior=0;
  const filtros=['2027-01-07','2027-01-10',null,null,null,null];
  for(const volumen of [1000,10000,50000]) {
    await sembrar(bd,anterior+1,volumen);
    anterior=volumen;
    const reporte_actual=await medir(bd,consultaReporte(false),filtros);
    const reporte_historico=await medir(bd,consultaReporte(true),filtros);
    const base={recepcion:await medir(bd,CONSULTA_PROXIMA,[1,null]),medicina:await medir(bd,CONSULTA_PROXIMA,[1,1])};
    for(const [,ddl] of candidatos)await bd.query(ddl);
    await bd.query('ANALYZE');
    const con_indice={recepcion:await medir(bd,CONSULTA_PROXIMA,[1,null]),medicina:await medir(bd,CONSULTA_PROXIMA,[1,1])};
    resultados.push({volumen,reporte_actual,reporte_historico,base,con_indice});
    for(const [indice] of candidatos)await bd.query(`DROP INDEX ${indice}`);
  }
  const consolidacion_final={ambiente,muestras_por_caso:7,calentamiento:1,
    consulta_proxima:CONSULTA_PROXIMA,reporte_actual:consultaReporte(false),reporte_historico:consultaReporte(true),
    notas:'PostgreSQL local, datos sintéticos, una cita pendiente por sede y los índices auxiliares de 06. El filtro del reporte usa el mismo periodo en ambos criterios.',
    indices_candidatos:candidatos.map(([,ddl])=>ddl),resultados};
  if(salida) {
    const existente=JSON.parse(await readFile(salida,'utf8'));
    await writeFile(salida,JSON.stringify({...existente,consolidacion_final},null,2)+'\n','utf8');
  }
  console.log(JSON.stringify(resultados.map((r)=>({volumen:r.volumen,recepcion:r.base.recepcion.ejecucion_ms,
    recepcion_indice:r.con_indice.recepcion.ejecucion_ms,medicina:r.base.medicina.ejecucion_ms,
    medicina_indice:r.con_indice.medicina.ejecucion_ms,reporte_actual:r.reporte_actual.ejecucion_ms,
    reporte_historico:r.reporte_historico.ejecucion_ms}))));
  await require('../src/config/database').pool.end();
}

async function main() {
  const entrada=process.env.TEST_DATABASE_URL;
  if (!entrada) throw Error('Define TEST_DATABASE_URL con PostgreSQL local de pruebas.');
  const url=new URL(entrada);
  if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.search) throw Error('La medición requiere PostgreSQL local sin parámetros de conexión.');
  const mantenimiento=new Pool({ connectionString:url.href });
  const nombre='nexo_bench_'+randomBytes(8).toString('hex');
  let bd, creada=false;
  try {
    await mantenimiento.query(`CREATE DATABASE ${nombre}`);
    creada=true;
    url.pathname='/'+nombre;
    bd=new Pool({connectionString:url.href,max:1});
    for(const f of archivos) await bd.query(await readFile(path.join(__dirname,'../sql',f),'utf8'));
    await bd.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;
      INSERT INTO nexo_usuario(usuario,nombre,clave_hash,rol,activo,id_sede,id_medico)
      VALUES ('bench','Cuenta sintética deshabilitada','sin-autenticacion','medico',false,1,1)`);
    const {rows:[ambiente]}=await bd.query(`
      SELECT current_setting('server_version') AS postgres,current_setting('shared_buffers') AS shared_buffers,
        current_setting('work_mem') AS work_mem,current_setting('block_size') AS block_size
    `);
    if(process.argv.includes('--consolidacion')) {
      process.env.DATABASE_URL=url.href;
      await medirConsolidacion(bd,process.argv.slice(2).find((x)=>!x.startsWith('--')),ambiente);
      return;
    }
    const resultados=[];
    let anterior=0;
    for(const volumen of [1000,10000,50000]) {
      await sembrar(bd,anterior+1,volumen);
      anterior=volumen;
      const antes={}, despues={};
      for(const [caso,[sql,params]] of Object.entries(consultas)) antes[caso]=await medir(bd,sql,params);
      for(const [,ddl] of indices) await bd.query(ddl);
      await bd.query('ANALYZE');
      for(const [caso,[sql,params]] of Object.entries(consultas)) despues[caso]=await medir(bd,sql,params);
      resultados.push({ volumen,antes,despues });
      for(const [indice] of indices) await bd.query(`DROP INDEX ${indice}`);
      console.log('Volumen sintético medido: '+volumen);
    }
    const informe={ ambiente,muestras_por_caso:7,calentamiento:1,
      consultas:Object.fromEntries(Object.entries(consultas).map(([k,v]) => [k,v[0]])),
      indices_candidatos:indices.map((i) => i[1]), resultados };
    const salida=process.argv[2];
    if (salida) await writeFile(salida,JSON.stringify(informe,null,2)+'\n','utf8');
    else console.log(JSON.stringify(informe,null,2));
  } finally {
    if (bd) await bd.end();
    if (creada) await mantenimiento.query(`DROP DATABASE ${nombre}`);
    await mantenimiento.end();
  }
}

main().catch((e) => { console.error('No se pudo completar la medición: '+(e.code || e.message)); process.exitCode=1; });
