const { before, after, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');

const destino = process.env.TEST_DATABASE_URL;
const nombreBD = 'nexo_test_' + randomBytes(8).toString('hex');
const clave = randomBytes(18).toString('base64url');
const base = path.join(__dirname,'../..');
let mantenimiento, bd, servidor, url, cookies = {}, ids = {}, datos;

async function api(metodo, ruta, usuario, body) {
  const respuesta = await fetch(url + ruta,{
    method: metodo, headers:{ 'Content-Type':'application/json', ...(cookies[usuario] ? {Cookie:cookies[usuario]} : {}) },
    body:body===undefined ? undefined : JSON.stringify(body)
  });
  const tipo=respuesta.headers.get('content-type') || '';
  const cuerpo=tipo.includes('json') ? await respuesta.json() : await respuesta.text();
  if (respuesta.status===200 && ruta==='/api/acceso/iniciar') cookies[body.usuario]=respuesta.headers.get('set-cookie').split(';')[0];
  return { status:respuesta.status,cuerpo };
}

const entrar = (usuario) => api('POST','/api/acceso/iniciar',null,{ usuario,clave });
const crearUsuario = async (u) => {
  const r = await api('POST','/api/usuarios','admin',{ nombre:u.usuario,clave,...u });
  assert.equal(r.status,201,JSON.stringify(r.cuerpo));
  ids[u.usuario]=r.cuerpo.id_usuario;
};

describe('Nexo Salud sobre PostgreSQL', { skip: !destino && 'Define TEST_DATABASE_URL para un PostgreSQL local de pruebas.' }, () => {
  before(async () => {
    const conexion=new URL(destino);
    if (!['127.0.0.1','localhost','[::1]'].includes(conexion.hostname) || conexion.search) throw Error('TEST_DATABASE_URL debe apuntar a PostgreSQL local sin parámetros de conexión.');
    mantenimiento=new Pool({connectionString:conexion.href});
    await mantenimiento.query(`CREATE DATABASE ${nombreBD}`);
    conexion.pathname='/'+nombreBD;
    process.env.DATABASE_URL=conexion.href;
    bd=require('../../src/config/database');
    for (const archivo of ['01_esquema_origen.sql','02_datos_prueba.sql','03_fragmentos.sql','06_optimizaciones.sql',
      'migraciones/07_identidad.sql','migraciones/08_profesionales.sql','migraciones/09_historial.sql',
      'migraciones/10_auditoria.sql','migraciones/11_reportes.sql','migraciones/12_busqueda_pacientes.sql',
      'migraciones/13_especialidad_normalizada.sql','migraciones/14_especialidad_historica.sql','datos/horarios_demo.sql']) {
      await bd.query(await readFile(path.join(base,'sql',archivo),'utf8'));
    }
    const usuarios=require('../../src/services/usuario.service');
    ids.admin=(await usuarios.crear({usuario:'admin',nombre:'Administrador de prueba',clave,rol:'administrador'})).id_usuario;
    const app=require('../../src/app');
    servidor=await new Promise((resolve,reject) => {
      const s=app.listen(0,'127.0.0.1',() => resolve(s));
      s.on('error',reject);
    });
    url='http://127.0.0.1:'+servidor.address().port;
    assert.equal((await entrar('admin')).status,200);
    await crearUsuario({usuario:'recepcion1',rol:'recepcion',id_sede:1});
    await crearUsuario({usuario:'medico1',rol:'medico',id_sede:1,id_medico:1});
    await crearUsuario({usuario:'medico2',rol:'medico',id_sede:1,id_medico:2});
    await crearUsuario({usuario:'supervisor',rol:'supervisor'});
    for (const u of ['recepcion1','medico1','medico2','supervisor']) assert.equal((await entrar(u)).status,200);
    const {rows:[p]}=await bd.query('SELECT id_paciente FROM paciente_publico WHERE id_sede_registro=1 ORDER BY id_paciente LIMIT 1');
    const {rows:[otro]}=await bd.query('SELECT id_paciente FROM paciente_publico WHERE id_sede_registro=2 ORDER BY id_paciente LIMIT 1');
    datos={paciente:p.id_paciente,pacienteOtra:otro.id_paciente};
  },{timeout:30000});

  after(async () => {
    if (servidor) await new Promise((resolve) => servidor.close(resolve));
    if (bd) await bd.closePool();
    if (mantenimiento) {
      await mantenimiento.query(`DROP DATABASE IF EXISTS ${nombreBD}`);
      await mantenimiento.end();
    }
  });

  it('protege cuentas, fichas de otra sede y datos clínicos',async () => {
    assert.equal((await api('GET','/api/usuarios',null)).status,401);
    assert.equal((await api('GET','/api/usuarios','supervisor')).status,403);
    assert.equal((await api('GET','/api/historial?paciente='+datos.paciente,'admin')).status,403);
    const ficha=await api('GET','/api/pacientes/'+datos.paciente+'?vista=completa','recepcion1');
    assert.equal(ficha.status,200);
    assert.ok(Object.hasOwn(ficha.cuerpo,'dni'));
    assert.ok(!Object.hasOwn(ficha.cuerpo,'alergias'));
    assert.equal((await api('GET','/api/pacientes/'+datos.pacienteOtra,'recepcion1')).status,403);
    assert.equal((await api('GET','/api/citas?id_sede=2','recepcion1')).status,403);
    assert.equal((await api('GET','/api/distribucion','recepcion1')).status,403);
    assert.equal((await api('GET','/api/medicos?sede=2','recepcion1')).status,403);
    assert.equal((await api('GET','/api/medicos/detalle/2','medico1')).status,403);
    assert.deepEqual((await api('GET','/api/medicos','medico1')).cuerpo.map((m)=>m.id_medico),[1]);
    assert.equal((await api('GET','/api/especialidades','medico1')).cuerpo.length,1);
    assert.equal((await api('GET','/api/profesionales/1/disponibilidad?fecha=2035-06-04','supervisor')).status,403);
    const cuenta=await api('GET','/api/usuarios','admin');
    assert.ok(cuenta.cuerpo.filas.every((u) => !Object.hasOwn(u,'clave_hash')));
    const {rows:[{formato}]}=await bd.query("SELECT split_part(clave_hash,'$',1) AS formato FROM nexo_usuario WHERE usuario='admin'");
    assert.equal(formato,'scrypt-v1');
  });

  it('valida el DNI del paciente, conserva el documento y autocompleta solo datos ficticios para recepción',async (t) => {
    const bandera = process.env.NEXO_DNI_DEMO;
    t.after(() => {
      if (bandera === undefined) delete process.env.NEXO_DNI_DEMO;
      else process.env.NEXO_DNI_DEMO = bandera;
    });
    const ruta = '/api/pacientes/consultar-dni';
    process.env.NEXO_DNI_DEMO = 'false';
    assert.equal((await api('POST',ruta,'recepcion1',{dni:'00000000'})).status,404);
    process.env.NEXO_DNI_DEMO = 'true';
    assert.equal((await api('GET','/api/acceso','recepcion1')).cuerpo.demo_dni,true);
    assert.equal((await api('POST',ruta,null,{dni:'00000000'})).status,401);
    assert.equal((await api('POST',ruta,'supervisor',{dni:'00000000'})).status,403);
    for (const dni of ['0000000A','0000000','000000000',0]) {
      const entrada = {nombres:'Nombre',apellidos:'Ficticio',fecha_nacimiento:'1990-05-05',sexo:'F',id_sede_registro:1,dni};
      assert.equal((await api('POST',ruta,'recepcion1',{dni})).status,400);
      assert.equal((await api('POST','/api/pacientes','recepcion1',entrada)).status,400);
    }
    const demo = await api('POST',ruta,'recepcion1',{dni:'00000000'});
    assert.equal(demo.status,200);
    assert.deepEqual(demo.cuerpo,{sugerencia:{nombres:'Andrea',apellidos:'Ríos Ejemplo'}});
    assert.deepEqual((await api('POST',ruta,'recepcion1',{dni:'00000001'})).cuerpo,{sugerencia:null});
    const ficha = '/api/pacientes/'+datos.paciente;
    const anterior = (await api('GET',ficha+'?vista=completa','recepcion1')).cuerpo.dni;
    assert.equal((await api('PUT',ficha,'recepcion1',{dni:'01010101'})).status,400);
    assert.equal((await api('GET',ficha+'?vista=completa','recepcion1')).cuerpo.dni,anterior);
  });

  it('valida colegiatura, especialidad y horarios incompatibles',async () => {
    const es=await api('POST','/api/especialidades','admin',{nombre:'Especialidad sintética'});
    assert.equal(es.status,201,JSON.stringify(es.cuerpo));
    const medico={nombres:'Marta',apellidos:'Prueba',dni:'99910811',colegiatura:'PR-101',
      id_sede:1,id_especialidad:es.cuerpo.id_especialidad};
    for (const cambio of [{dni:undefined},{dni:'9991081A'},{dni:99910811},{nombres:'Marta 2'},{telefono:'(    )'},{colegiatura:'PR@101'},{telefono:'123456\u0000'}]) {
      assert.equal((await api('POST','/api/profesionales','admin',{...medico,...cambio})).status,400);
    }
    const alta=await api('POST','/api/profesionales','admin',medico);
    assert.equal(alta.status,201,JSON.stringify(alta.cuerpo));
    datos.medicoNuevo=alta.cuerpo.id_medico;
    datos.medicoFicha=medico;
    assert.equal((await api('PUT','/api/profesionales/'+datos.medicoNuevo,'admin',{...medico,dni:undefined})).status,200);
    const {rows:[identidad]}=await bd.query('SELECT dni FROM medico WHERE id_medico=$1',[datos.medicoNuevo]);
    assert.equal(identidad.dni,medico.dni);
    assert.equal((await api('POST','/api/profesionales','admin',{...medico,dni:'99910812'})).status,409);
    assert.equal((await api('POST','/api/profesionales','admin',{...medico,dni:'99910812',colegiatura:'PR-102',id_especialidad:99999})).status,400);
    const h={dia:1,inicio_min:480,fin_min:600,intervalo_min:30,activo:true};
    const ruta='/api/profesionales/'+datos.medicoNuevo+'/horarios';
    const creado=await api('POST',ruta,'admin',h);
    assert.equal(creado.status,201);
    datos.horarioNuevo=creado.cuerpo;
    assert.equal((await api('POST',ruta,'admin',{...h,inicio_min:510})).status,409);
  });

  it('permite reservar una hora disponible y evita dos reservas simultáneas',async () => {
    const fecha='2035-06-04';
    const ruta='/api/profesionales/'+datos.medicoNuevo+'/disponibilidad?fecha='+fecha;
    const antes=await api('GET',ruta,'recepcion1');
    assert.equal(antes.status,200,JSON.stringify(antes.cuerpo));
    assert.ok(antes.cuerpo.length>0);
    const cita={id_paciente:datos.paciente,id_medico:datos.medicoNuevo,id_sede:1,fecha_hora:fecha+' 08:00:00',motivo:'Agenda ficticia'};
    const resultados=await Promise.all([api('POST','/api/citas','recepcion1',cita),api('POST','/api/citas','recepcion1',cita)]);
    assert.deepEqual(resultados.map((r) => r.status).sort(),[201,409],JSON.stringify(resultados));
    datos.citaAgenda=resultados.find((r) => r.status===201).cuerpo.id_cita;
    const despues=await api('GET',ruta,'recepcion1');
    assert.equal(despues.cuerpo.length,antes.cuerpo.length-1);
    assert.equal((await api('POST','/api/citas','recepcion1',{...cita,fecha_hora:fecha+' 23:00:00'})).status,400);
    const agenda=await api('GET','/api/agenda?inicio='+fecha+'&fin='+fecha,'recepcion1');
    assert.ok(agenda.cuerpo.citas.some((c) => c.id_cita===datos.citaAgenda));
    const cambio=await api('PUT','/api/profesionales/'+datos.medicoNuevo+'/horarios/'+datos.horarioNuevo.id_horario,'admin',
      {...datos.horarioNuevo,activo:false});
    assert.equal(cambio.status,409,JSON.stringify(cambio.cuerpo));
    assert.equal((await api('PUT','/api/profesionales/'+datos.medicoNuevo,'admin',{...datos.medicoFicha,activo:false})).status,409);
    const especialidad='/api/especialidades/'+datos.medicoFicha.id_especialidad;
    assert.equal((await api('PUT',especialidad,'admin',{nombre:'Nombre de prueba',activa:false})).status,409);
    assert.equal((await api('PUT',especialidad,'admin',{nombre:'Especialidad renombrada',activa:true})).status,200);
    assert.equal((await api('GET','/api/medicos/detalle/'+datos.medicoNuevo,'admin')).cuerpo.especialidad,'Especialidad renombrada');
    await bd.query('UPDATE medico SET activo=false WHERE id_medico=$1',[datos.medicoNuevo]);
    assert.equal((await api('POST','/api/citas','recepcion1',{...cita,fecha_hora:fecha+' 09:00:00'})).status,400);
  });

  it('registra la atención atómicamente, limita su consulta y guarda correcciones',async () => {
    const {rows:[c]}=await bd.query("INSERT INTO cita_ica(id_paciente,id_medico,id_sede,fecha_hora,motivo) VALUES ($1,1,1,'2025-02-03 08:00','Motivo de prueba') RETURNING id_cita",[datos.paciente]);
    const entrada={id_cita:c.id_cita,id_paciente:datos.paciente,diagnostico:'Texto clínico sintético'};
    assert.equal((await api('POST','/api/historial','medico1',{...entrada,id_paciente:datos.pacienteOtra})).status,400);
    const creada=await api('POST','/api/historial','medico1',entrada);
    assert.equal(creada.status,201,JSON.stringify(creada.cuerpo));
    const ruta='/api/historial/'+creada.cuerpo.id_atencion;
    assert.equal((await api('GET',ruta,'medico2')).status,404);
    assert.equal((await api('GET',ruta,'recepcion1')).status,403);
    assert.equal((await api('GET','/api/citas/'+c.id_cita,'medico1')).cuerpo.estado,'ATENDIDA');
    assert.equal((await api('POST','/api/historial','medico1',entrada)).status,409);
    const editada=await api('PUT',ruta,'medico1',{diagnostico:'Corrección ficticia',justificacion:'Prueba de trazabilidad',version:1});
    assert.equal(editada.status,200,JSON.stringify(editada.cuerpo));
    const actual=await api('GET',ruta,'medico1');
    assert.equal(actual.cuerpo.version,2);
    assert.equal(actual.cuerpo.correcciones.length,1);
    const lista='/api/historial?paciente='+datos.paciente;
    const periodo=lista+'&inicio=2025-02-03&fin=2025-02-03';
    const agenda='/api/agenda?inicio=2025-02-03&fin=2025-02-03';
    const citaEnAgenda=(r) => r.cuerpo.citas.find((fila) => fila.id_cita===c.id_cita);
    assert.equal(citaEnAgenda(await api('GET',agenda,'medico1')).id_atencion,creada.cuerpo.id_atencion);
    assert.equal(citaEnAgenda(await api('GET',agenda,'recepcion1')).id_atencion,undefined);
    const filtradas=await api('GET',periodo+'&sede=1&medico=1','medico1');
    assert.deepEqual(filtradas.cuerpo.filas.map((a) => a.id_atencion),[creada.cuerpo.id_atencion]);
    assert.deepEqual((await api('GET',periodo+'&desde='+creada.cuerpo.id_atencion,'medico1')).cuerpo.filas,[]);
    assert.equal((await api('GET',lista+'&sede=2','medico1')).status,403);
    assert.equal((await api('GET',lista+'&medico=2','medico1')).status,403);
  });

  it('revierte la atención si falla el cierre de la cita',async () => {
    const {rows:[c]}=await bd.query("INSERT INTO cita_ica(id_paciente,id_medico,id_sede,fecha_hora,motivo) VALUES ($1,1,1,'2025-02-03 08:30','Fallo controlado') RETURNING id_cita",[datos.paciente]);
    await bd.query(`
      CREATE FUNCTION probar_fallo() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.id_cita=${c.id_cita} AND NEW.estado='ATENDIDA' THEN RAISE EXCEPTION 'Fallo de prueba'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER probar_fallo BEFORE UPDATE ON cita_ica FOR EACH ROW EXECUTE FUNCTION probar_fallo();
    `);
    try {
      const r=await api('POST','/api/historial','medico1',{id_cita:c.id_cita,id_paciente:datos.paciente,diagnostico:'Prueba de reversión'});
      assert.equal(r.status,500);
      assert.equal((await bd.query('SELECT 1 FROM atencion_medica WHERE id_cita=$1',[c.id_cita])).rowCount,0);
      assert.equal((await bd.query('SELECT estado FROM cita_ica WHERE id_cita=$1',[c.id_cita])).rows[0].estado,'PROGRAMADA');
    } finally { await bd.query('DROP TRIGGER probar_fallo ON cita_ica; DROP FUNCTION probar_fallo()'); }
  });

  it('registra responsables y cambios sin guardar contenido clínico ni secretos',async () => {
    const r=await api('GET','/api/actividad?usuario='+ids.medico1,'supervisor');
    assert.equal(r.status,200,JSON.stringify(r.cuerpo));
    assert.ok(r.cuerpo.filas.some((a) => a.entidad==='Atención' && a.operacion==='INSERT'));
    assert.ok(r.cuerpo.filas.some((a) => a.entidad==='Atención' && a.operacion==='UPDATE'));
    assert.ok(!JSON.stringify(r.cuerpo).includes('Texto clínico sintético'));
    assert.ok(!JSON.stringify(r.cuerpo).includes('clave_hash'));
    assert.equal((await api('GET','/api/actividad','recepcion1')).status,403);
    const {rows:[evento]}=await bd.query("SELECT id_evento FROM nexo_auditoria WHERE entidad='cita' AND id_registro=$1",[datos.citaAgenda]);
    assert.equal((await api('GET','/api/actividad/'+evento.id_evento,'admin')).cuerpo.usuario,'recepcion1');
    const {rows:[borrable]}=await bd.query("INSERT INTO especialidad(nombre) VALUES ('Catálogo temporal de prueba') RETURNING id_especialidad");
    await bd.conActor(ids.admin,() => bd.query('DELETE FROM especialidad WHERE id_especialidad=$1',[borrable.id_especialidad]));
    const {rows: eventos}=await bd.query(`SELECT operacion,id_usuario FROM nexo_auditoria
      WHERE entidad='especialidad' AND id_registro=$1 ORDER BY id_evento`,[borrable.id_especialidad]);
    assert.deepEqual(eventos,[{operacion:'INSERT',id_usuario:null},{operacion:'DELETE',id_usuario:ids.admin}]);
  });

  it('el rol PostgreSQL de ejecución lee la auditoría y carece de permisos de escritura',async () => {
    const rol='nexo_rol_'+randomBytes(6).toString('hex');
    await bd.query(`CREATE ROLE ${rol} NOLOGIN`);
    const pool=bd.pool;
    const cliente=await pool.connect();
    try {
      const permisos=await readFile(path.join(base,'sql/seguridad/permisos_runtime.sql'),'utf8');
      await cliente.query(permisos.replaceAll(':"rol_nexo"',rol));
      await cliente.query(`SET ROLE ${rol}`);
      assert.ok((await cliente.query('SELECT id_evento FROM nexo_auditoria LIMIT 1')).rowCount);
      await assert.rejects(() => cliente.query("UPDATE nexo_auditoria SET accion='update'"),{code:'42501'});
      await assert.rejects(() => cliente.query('DELETE FROM nexo_auditoria'),{code:'42501'});
    } finally {
      await cliente.query('RESET ROLE');
      await cliente.query(`DROP OWNED BY ${rol}; DROP ROLE ${rol}`);
      cliente.release();
    }
  });

  it('recepción puede reprogramar y cancelar sin cerrar una atención clínica',async () => {
    const fecha='2035-06-11';
    const c=await api('POST','/api/citas','recepcion1',{
      id_paciente:datos.paciente,id_medico:1,id_sede:1,fecha_hora:fecha+' 10:00:00',motivo:'Prueba agenda'
    });
    assert.equal(c.status,201,JSON.stringify(c.cuerpo));
    const ruta='/api/citas/'+c.cuerpo.id_cita;
    assert.equal((await api('PUT',ruta,'recepcion1',{estado:'ATENDIDA'})).status,403);
    assert.equal((await api('PUT',ruta,'recepcion1',{estado:'CANCELADA'})).status,200);
    const siguiente=await api('PUT',ruta,'recepcion1',{estado:'PROGRAMADA',fecha_hora:fecha+' 10:30:00'});
    assert.equal(siguiente.status,200,JSON.stringify(siguiente.cuerpo));
    assert.equal(siguiente.cuerpo.estado,'PROGRAMADA');
  });

  it('desactiva cuentas y revoca sesiones sin desactivar al último administrador',async () => {
    const recepcion={nombre:'Recepción ficticia',rol:'recepcion',id_sede:1,activo:false};
    assert.equal((await api('PUT','/api/usuarios/'+ids.recepcion1,'admin',recepcion)).status,200);
    assert.equal((await api('GET','/api/citas','recepcion1')).status,401);
    assert.equal((await entrar('recepcion1')).status,401);
    assert.equal((await api('PUT','/api/usuarios/'+ids.admin,'admin',{nombre:'Administrador',rol:'administrador',activo:false})).status,409);
  });

  it('agrupa citas sin duplicarlas y ofrece CSV solo a cuentas autorizadas',async () => {
    const q='?inicio=2035-06-04&fin=2035-06-04&sede=1';
    const r=await api('GET','/api/reportes'+q,'supervisor');
    assert.equal(r.status,200,JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.indicadores.citas,1);
    const soloCanceladas=await api('GET','/api/reportes'+q+'&estado=CANCELADA','supervisor');
    assert.equal(soloCanceladas.cuerpo.indicadores.citas,0);
    assert.equal(soloCanceladas.cuerpo.indicadores.base_cancelacion,1);
    assert.equal(soloCanceladas.cuerpo.indicadores.tasa_cancelacion,r.cuerpo.indicadores.tasa_cancelacion);
    assert.equal(r.cuerpo.por_medico.reduce((v,f) => v+f.citas,0),1);
    const vacio=await api('GET','/api/reportes?inicio=2040-01-01&fin=2040-01-02&sede=2','supervisor');
    assert.equal(vacio.cuerpo.indicadores.citas,0);
    const csv=await api('GET','/api/reportes/csv'+q+'&tipo=por_medico','admin');
    assert.equal(csv.status,200);
    assert.match(csv.cuerpo,/Marta Prueba/);
    assert.doesNotMatch(csv.cuerpo,/99910811|Agenda ficticia/);
    assert.equal((await api('GET','/api/reportes'+q,'medico1')).status,403);
  });

  it('adapta el inicio a los cuatro roles sin exponer citas fuera del ámbito autorizado',async () => {
    const ruta='/api/reportes/resumen';
    const [admin,supervisor,medico]=await Promise.all(['admin','supervisor','medico1'].map((rol)=>api('GET',ruta,rol)));
    for (const r of [admin,supervisor,medico]) assert.equal(r.status,200,JSON.stringify(r.cuerpo));
    assert.equal(admin.cuerpo.por_sede.length,3);
    assert.equal(supervisor.cuerpo.tendencia.length,7);
    assert.equal(admin.cuerpo.agenda,undefined);
    assert.equal(medico.cuerpo.actividad_reciente,undefined);
    assert.equal(medico.cuerpo.por_sede,undefined);
    assert.ok(medico.cuerpo.agenda.every((c)=>!Object.hasOwn(c,'motivo')));
    const rapida=await api('POST','/api/usuarios','admin',{usuario:'recepcion.lima',nombre:'Recepción de prueba',rol:'recepcion',id_sede:2,clave});
    assert.equal(rapida.status,201);
    assert.equal((await entrar('recepcion.lima')).status,200);
    const recepcion=await api('GET',ruta,'recepcion.lima');
    assert.equal(recepcion.status,200,JSON.stringify(recepcion.cuerpo));
    assert.equal(recepcion.cuerpo.sede,'Sede Lima');
    assert.equal(recepcion.cuerpo.por_sede,undefined);
    assert.equal(recepcion.cuerpo.sedes,undefined);
    assert.ok(recepcion.cuerpo.agenda.every((c)=>!Object.hasOwn(c,'puede_atender')));
  });

  it('el cambio de contraseña exige la anterior e invalida la sesión',async () => {
    const nueva=randomBytes(18).toString('base64url');
    const ruta='/api/usuarios/mi-clave';
    assert.equal((await api('PUT',ruta,'supervisor',{actual:'incorrecta',nueva})).status,400);
    assert.equal((await api('PUT',ruta,'supervisor',{actual:clave,nueva})).status,200);
    assert.equal((await api('GET','/api/acceso','supervisor')).status,401);
    assert.equal((await api('POST','/api/acceso/iniciar',null,{usuario:'supervisor',clave:nueva})).status,200);
  });

  it('la próxima cita de recepción y medicina sigue visible con más de doce registros anteriores',async () => {
    await crearUsuario({usuario:'recepcion.hoy',rol:'recepcion',id_sede:1});
    assert.equal((await entrar('recepcion.hoy')).status,200);
    const {rows:[{hoy,lunes}]}=await bd.query(`WITH reloj AS (SELECT (now() AT TIME ZONE 'America/Lima')::date AS hoy)
      SELECT hoy, hoy+(8-extract(isodow FROM hoy)::int)%7+CASE WHEN extract(isodow FROM hoy)=1 THEN 7 ELSE 0 END AS lunes FROM reloj`);
    await bd.query(`UPDATE cita_ica SET estado='CANCELADA'
      WHERE estado='PROGRAMADA' AND fecha_hora>=CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima'`);
    await bd.query(`INSERT INTO cita_ica(id_paciente,id_medico,id_sede,fecha_hora,motivo,estado)
      SELECT $1,1,1,$2::date,'Jornada ficticia','CANCELADA' FROM generate_series(1,13)`,[datos.paciente,hoy]);
    const base={id_paciente:datos.paciente,id_medico:1,id_sede:1,motivo:'Cita sintética'};
    const previa=await api('POST','/api/citas','recepcion.hoy',{...base,fecha_hora:lunes+' 08:00:00'});
    assert.equal(previa.status,201,JSON.stringify(previa.cuerpo));
    assert.equal((await api('PUT','/api/citas/'+previa.cuerpo.id_cita,'recepcion.hoy',{estado:'CANCELADA'})).status,200);
    const futura=await api('POST','/api/citas','recepcion.hoy',{...base,fecha_hora:lunes+' 09:00:00'});
    assert.equal(futura.status,201,JSON.stringify(futura.cuerpo));
    const ruta='/api/reportes/resumen';
    for (const rol of ['recepcion.hoy','medico1']) {
      const r=await api('GET',ruta,rol);
      assert.equal(r.status,200,JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo.agenda.length,12);
      assert.ok(r.cuerpo.agenda.every((c)=>c.fecha_hora.startsWith(hoy)));
      assert.equal(r.cuerpo.proxima_cita.id_cita,futura.cuerpo.id_cita);
      assert.equal(r.cuerpo.proxima_cita.fecha_hora.slice(0,10),lunes);
    }
    const otra=await api('POST','/api/citas','recepcion.hoy',{...base,id_medico:2,fecha_hora:lunes+' 08:00:00'});
    assert.equal(otra.status,201,JSON.stringify(otra.cuerpo));
    assert.equal((await api('GET',ruta,'recepcion.hoy')).cuerpo.proxima_cita.id_cita,otra.cuerpo.id_cita);
    assert.equal((await api('GET',ruta,'medico1')).cuerpo.proxima_cita.id_cita,futura.cuerpo.id_cita);
    assert.equal((await api('GET',ruta,'admin')).cuerpo.proxima_cita,undefined);
    assert.equal((await api('GET',ruta,'supervisor')).cuerpo.proxima_cita,undefined);
  });

  it('integra a los cuatro roles y conserva la especialidad de una atención cuando cambia el profesional',async () => {
    const categoria=async(nombre)=>{
      const r=await api('POST','/api/especialidades','admin',{nombre});
      assert.equal(r.status,201);
      return r.cuerpo.id_especialidad;
    };
    const primera=await categoria('Especialidad al programar');
    const segunda=await categoria('Especialidad al atender');
    const tercera=await categoria('Especialidad posterior');
    const ficha={nombres:'Profesional',apellidos:'Ficticio',dni:'09911600',id_sede:1,activo:true};
    const alta=await api('POST','/api/profesionales','admin',{...ficha,id_especialidad:primera});
    assert.equal(alta.status,201,JSON.stringify(alta.cuerpo));
    const profesional=alta.cuerpo.id_medico;
    const recurso='/api/profesionales/'+profesional;
    assert.equal((await api('POST',recurso+'/horarios','admin',{dia:1,inicio_min:480,fin_min:720,intervalo_min:30})).status,201);
    await crearUsuario({usuario:'medico.flujo',rol:'medico',id_sede:1,id_medico:profesional});
    assert.equal((await entrar('medico.flujo')).status,200);
    const paciente={nombres:'Persona',apellidos:'Sintética',dni:'99963172',fecha_nacimiento:'1990-05-05',sexo:'F',id_sede_registro:1};
    const altaPaciente=await api('POST','/api/pacientes','recepcion.hoy',paciente);
    assert.equal(altaPaciente.status,201,JSON.stringify(altaPaciente.cuerpo));
    const idPaciente=altaPaciente.cuerpo.id_paciente;
    assert.equal((await api('PUT','/api/pacientes/'+idPaciente,'recepcion.hoy',{telefono:'922333444'})).status,200);
    const dia='2035-06-18'; // Lunes sintético. El reloj de la cita se ajusta abajo para simular su llegada.
    const libres=await api('GET',recurso+'/disponibilidad?fecha='+dia,'recepcion.hoy');
    assert.equal(libres.status,200);
    assert.ok(libres.cuerpo.some((h)=>h.fecha_hora.endsWith('08:00:00')));
    const r=await api('POST','/api/citas','recepcion.hoy',{id_paciente:idPaciente,id_medico:profesional,id_sede:1,
      fecha_hora:dia+' 08:00:00',motivo:'Consulta sintética de integración'});
    assert.equal(r.status,201,JSON.stringify(r.cuerpo));
    const cita=r.cuerpo.id_cita;
    assert.equal((await api('GET','/api/agenda?inicio='+dia+'&fin='+dia,'medico.flujo')).cuerpo.citas[0].id_cita,cita);
    assert.equal((await api('GET','/api/reportes/resumen','medico.flujo')).cuerpo.proxima_cita.id_cita,cita);
    const cambiar=(id_especialidad)=>api('PUT',recurso,'admin',{...ficha,id_especialidad});
    const reprogramada='2035-06-25';
    assert.equal((await api('PUT','/api/citas/'+cita,'recepcion.hoy',{fecha_hora:reprogramada+' 08:00:00'})).status,200);
    await bd.query("UPDATE cita_ica SET fecha_hora='2025-03-03 08:00' WHERE id_cita=$1",[cita]);
    assert.equal((await cambiar(segunda)).status,200);
    assert.equal((await api('GET','/api/historial/pacientes?q=Sintética','medico.flujo')).cuerpo[0].id_paciente,idPaciente);
    const atencion=await api('POST','/api/historial','medico.flujo',{id_cita:cita,id_paciente:idPaciente,diagnostico:'Resultado ficticio de integración'});
    assert.equal(atencion.status,201,JSON.stringify(atencion.cuerpo));
    assert.equal((await api('GET','/api/citas/'+cita,'recepcion.hoy')).cuerpo.estado,'ATENDIDA');
    assert.equal((await cambiar(tercera)).status,200);
    const persistida=await bd.query(`SELECT c.id_especialidad_programada,a.id_especialidad_atencion
      FROM v_cita c JOIN atencion_medica a USING(id_cita,id_sede) WHERE c.id_cita=$1`,[cita]);
    assert.deepEqual(persistida.rows[0],{id_especialidad_programada:primera,id_especialidad_atencion:segunda});
    const informe=await api('GET',`/api/reportes?inicio=2025-03-03&fin=2025-03-03&sede=1&medico=${profesional}`,'supervisor');
    assert.equal(informe.status,200,JSON.stringify(informe.cuerpo));
    assert.deepEqual(informe.cuerpo.por_especialidad,[{nombre:'Especialidad al atender',citas:1,atendidas:1,canceladas:0}]);
    assert.equal((await api('GET','/api/historial/'+atencion.cuerpo.id_atencion,'admin')).status,403);
    assert.equal((await api('GET','/api/historial/'+atencion.cuerpo.id_atencion,'medico1')).status,404);
    assert.equal((await api('PUT','/api/usuarios/'+ids.admin,'supervisor',{})).status,403);
    const actividad=await api('GET','/api/actividad?usuario='+ids['medico.flujo'],'supervisor');
    assert.ok(actividad.cuerpo.filas.some((f)=>f.entidad==='Atención' && f.operacion==='INSERT'));
    assert.doesNotMatch(JSON.stringify(actividad.cuerpo),/Resultado ficticio de integración|clave_hash/);
    assert.equal((await api('POST','/api/acceso/cerrar','medico.flujo',{})).status,200);
    assert.equal((await api('GET','/api/acceso','medico.flujo')).status,401);
  });
});
