const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Client } = require('pg');
const { crearHash } = require('../src/services/credenciales');

const slugDe = (texto) => texto.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const manana = [1,3,5].map((dia)=>({dia,inicio:540,fin:720,intervalo:30}));
const tarde = [2,4].map((dia)=>({dia,inicio:840,fin:1020,intervalo:30}));

async function fueraDeHorario(client,id, bloques) {
  const {rows:[{total}]}=await client.query(`WITH futuras AS (
    SELECT extract(isodow FROM fecha_hora)::int AS dia,
      (extract(hour FROM fecha_hora)*60+extract(minute FROM fecha_hora))::int AS minuto
    FROM v_cita WHERE id_medico=$1 AND estado='PROGRAMADA' AND fecha_hora>=CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima'
  ) SELECT count(*)::int AS total FROM futuras f WHERE NOT EXISTS (
    SELECT 1 FROM jsonb_to_recordset($2::jsonb) h(dia int,inicio int,fin int,intervalo int)
    WHERE f.dia=h.dia AND f.minuto>=h.inicio AND f.minuto+h.intervalo<=h.fin AND (f.minuto-h.inicio)%h.intervalo=0)`,
  [id,JSON.stringify(bloques)]);
  return total;
}

async function planificar(client,completos) {
  const {rows:cuentas}=await client.query('SELECT id_usuario,usuario,rol,activo,id_sede,id_medico FROM nexo_usuario ORDER BY id_usuario');
  const {rows:medicos}=await client.query(`SELECT m.id_medico,m.id_sede,
    EXISTS(SELECT 1 FROM medico_horario h WHERE h.id_medico=m.id_medico) AS tiene_horarios
    FROM medico m JOIN especialidad e USING(id_especialidad) WHERE m.activo AND e.activa ORDER BY m.id_medico`);
  const {rows:sucursales}=await client.query('SELECT id_sede,region FROM sede ORDER BY id_sede');
  const plan=[], horarios=[], advertencias=[];
  const admin=cuentas.find((c)=>c.rol==='administrador' && c.activo);
  if (!admin) throw Error('Crea primero una cuenta administradora con scripts/crear-administrador.js.');
  function nueva(rol,usuario,nombre,id_sede=null,id_medico=null) {
    if (cuentas.some((c)=>c.rol===rol && c.activo && c.id_sede===id_sede
      && (rol!=='medico' || medicos.some((m)=>m.id_medico===c.id_medico)))) return;
    if (cuentas.some((c)=>c.usuario===usuario)) { advertencias.push(`${usuario} ya existe. Revisa su estado y alcance.`); return; }
    if (rol==='medico' && !id_medico) { advertencias.push(`${usuario} requiere un profesional activo sin cuenta.`); return; }
    plan.push({usuario,nombre,rol,id_sede,id_medico});
  }
  for (const {id_sede:sede,region:nombre} of sucursales) {
    const slug=slugDe(nombre);
    nueva('recepcion','recepcion.'+slug,'Recepción '+nombre,sede);
    const libres=medicos.filter((m)=>m.id_sede===sede);
    const existente=cuentas.find((c)=>c.activo && c.rol==='medico' && c.id_sede===sede && libres.some((m)=>m.id_medico===c.id_medico));
    const elegido=existente ? libres.find((m)=>m.id_medico===existente.id_medico) : libres.find((m)=>!cuentas.some((c)=>c.id_medico===m.id_medico));
    nueva('medico','medico.'+slug,'Medicina '+nombre,sede,elegido?.id_medico);
    const seleccion=completos ? libres : elegido ? [elegido] : [];
    for (const profesional of seleccion.filter((m)=>!m.tiene_horarios)) {
      const bloques=completos ? [...manana,...tarde] : manana;
      const conflictos=await fueraDeHorario(client,profesional.id_medico,bloques);
      if (conflictos) advertencias.push(`Profesional ${profesional.id_medico}: ${conflictos} cita(s) futura(s) quedarían fuera de estos horarios.`);
      else horarios.push({id_medico:profesional.id_medico,id_sede:sede,sede:nombre,bloques});
    }
  }
  nueva('supervisor','supervisor','Supervisión Nexo Salud');
  return {admin:admin.id_usuario,cuentas:plan,horarios,advertencias};
}

async function ejecutar() {
  const aplicar=process.argv.includes('--apply');
  const crearCuentas=process.argv.includes('--cuentas');
  const cargarHorarios=process.argv.includes('--horarios');
  const completos=process.argv.includes('--horarios-completos');
  const conexion=process.env.NEXO_DEMO_DATABASE_URL || (!aplicar && require('dotenv').parse(fs.readFileSync('.env')).DATABASE_URL);
  if (!conexion || (aplicar && !crearCuentas && !cargarHorarios)) {
    throw Error('Usa NEXO_DEMO_DATABASE_URL y --apply con --cuentas o --horarios para el destino autorizado.');
  }
  const destino=process.env.NEXO_DEMO_CREDENCIALES;
  if (aplicar && crearCuentas && (!destino || !path.isAbsolute(destino)
      || path.relative(process.cwd(),destino).split(path.sep)[0]!=='..' && path.parse(destino).root===path.parse(process.cwd()).root)) {
    throw Error('Indica en NEXO_DEMO_CREDENCIALES un archivo nuevo y privado fuera del proyecto.');
  }
  const client=new Client({connectionString:conexion,connectionTimeoutMillis:12000});
  let escrito=false, confirmado=false;
  try {
    await client.connect();
    await client.query((aplicar ? 'BEGIN' : 'BEGIN READ ONLY')+"; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s'");
    if (aplicar) await client.query('SELECT pg_advisory_xact_lock(1200801)');
    const {admin,cuentas,horarios,advertencias}=await planificar(client,completos);
    if (aplicar) await client.query("SELECT set_config('nexo.actor',$1,true)",[String(admin)]);
    if (aplicar && crearCuentas && cuentas.length) {
      const accesos=[];
      for (const c of cuentas) {
        const clave=randomBytes(20).toString('base64url');
        await client.query(`INSERT INTO nexo_usuario(usuario,nombre,rol,id_sede,id_medico,clave_hash) VALUES ($1,$2,$3,$4,$5,$6)`,
          [c.usuario,c.nombre,c.rol,c.id_sede,c.id_medico,await crearHash(clave)]);
        accesos.push(c.usuario+'\t'+clave);
      }
      fs.writeFileSync(destino,'Usuario\tContraseña inicial\n'+accesos.join('\n')+'\n',{flag:'wx',mode:0o600});
      escrito=true;
    }
    let bloquesCreados=0;
    if (aplicar && cargarHorarios) for (const h of horarios) {
      await client.query('SELECT id_medico FROM medico WHERE id_medico=$1 FOR NO KEY UPDATE',[h.id_medico]);
      if (await fueraDeHorario(client,h.id_medico,h.bloques)) throw Error('Cambió la agenda durante la actualización. Revisa el plan nuevamente.');
      const {rowCount}=await client.query(`INSERT INTO medico_horario(id_medico,id_sede,dia,inicio_min,fin_min,intervalo_min)
        SELECT m.id_medico,m.id_sede,d.dia,d.inicio,d.fin,d.intervalo FROM medico m JOIN especialidad e USING(id_especialidad)
        CROSS JOIN jsonb_to_recordset($3::jsonb) d(dia smallint,inicio smallint,fin smallint,intervalo smallint)
        WHERE m.id_medico=$1 AND m.id_sede=$2 AND m.activo AND e.activa
          AND NOT EXISTS (SELECT 1 FROM medico_horario h WHERE h.id_medico=m.id_medico)`,
        [h.id_medico,h.id_sede,JSON.stringify(h.bloques)]);
      bloquesCreados+=rowCount;
    }
    await client.query('COMMIT');
    confirmado=true;
    console.log(JSON.stringify({modo:aplicar ? 'aplicacion' : 'previsualizacion',cuentas:cuentas.map(({nombre,...c})=>c),horarios,bloquesCreados,advertencias},null,2));
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    if (escrito && !confirmado && error.code && /^23/.test(error.code)) fs.unlinkSync(destino);
    throw error;
  } finally { await client.end().catch(()=>{}); }
}

ejecutar().catch((error)=>{console.error(error.code || error.message);process.exitCode=1;});
