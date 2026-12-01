// =====================================================================
// Nexo Salud · Pruebas del flujo anterior sobre PostgreSQL de pruebas
// Archivo: tests/e2e/neon.e2e.test.js
//
// Ejecutar con TEST_E2E_DATABASE_URL explícita y npm run test:e2e.
//
// Qué hace:
//   · Levanta la aplicación real y la usa por HTTP, igual que el navegador.
//   · Crea SUS PROPIOS pacientes y citas (nombres marcados, DNI y horarios aleatorios),
//     así que no depende de los datos de demostración y se puede repetir las veces
//     que haga falta sin chocar con ejecuciones anteriores.
//   · Borra todo lo que creó (incluso si una prueba falla) y al final comprueba que
//     el número de pacientes y de citas es exactamente el de antes de empezar.
//
// La conexión normal configurada en .env queda fuera de la ejecución.
// =====================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { Pool } = require('pg');

const RAIZ = path.join(__dirname, '..', '..');
const conexionPruebas = process.env.TEST_E2E_DATABASE_URL || process.env.TEST_DATABASE_URL;
let cookieSesion;

const SIN_BD = !conexionPruebas;
const OMITIR = SIN_BD ? 'Configura TEST_E2E_DATABASE_URL para una base aislada y vuelve a ejecutar las pruebas.' : false;

const nombreBD = 'nexo_e2e_' + randomBytes(8).toString('hex');
let mantenimiento, bd, baseCreada = false;

// ── Utilidades ──
const entero = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const dos = (n) => String(n).padStart(2, '0');
const marca = `E2E${Date.now().toString(36)}`;           // identifica lo creado en esta ejecución
const usados = new Set();

/** Fecha futura aleatoria (entre 14 y 100 meses) con minutos redondos. No se repite en la ejecución. */
function fechaFutura() {
  for (;;) {
    const d = new Date(Date.now() + entero(420, 3000) * 864e5);
    const f = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(entero(8, 19))}:${['00', '15', '30', '45'][entero(0, 3)]}:00`;
    if (!usados.has(f)) { usados.add(f); return f; }
  }
}
/** Fecha pasada aleatoria (2015 a 2022), para citas atendidas retroactivas. */
const fechaPasada = () => `${entero(2015, 2022)}-${dos(entero(1, 12))}-${dos(entero(1, 28))} ${dos(entero(8, 19))}:${['00', '15', '30', '45'][entero(0, 3)]}:00`;
const claves = (o) => Object.keys(o).sort().join(',');

let servidor, url;
const creados = { pacientes: [], citas: [] };
let base = {};            // conteos y datos de referencia antes de empezar
let sedeA, sedeB, medicoA, medicoB;

async function llamar(metodo, ruta, cuerpo) {
  const r = await fetch(url + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(cookieSesion ? { Cookie: cookieSesion } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });
  const texto = await r.text();
  let json = null; try { json = texto ? JSON.parse(texto) : null; } catch (e) { json = texto; }
  return { status: r.status, cuerpo: json, cabeceras: r.headers };
}

/** Crea un paciente propio (DNI aleatorio; reintenta si justo coincide con uno existente). */
async function crearPaciente(extra = {}) {
  for (let intento = 0; intento < 8; intento++) {
    const dni = `9${String(entero(0, 9999999)).padStart(7, '0')}`;
    const r = await llamar('POST', '/api/pacientes', { nombres: 'Prueba Automatica', apellidos: 'Backend Neon', fecha_nacimiento: '1992-03-15', sexo: 'F', id_sede_registro: sedeA.id_sede, dni, telefono: '987654321', correo: 'e2e@prueba.pe', direccion: 'Calle de Prueba 123', grupo_sanguineo: 'O+', alergias: 'Ninguna', ...extra });
    if (r.status === 201) { creados.pacientes.push(r.cuerpo.id_paciente); return { id: r.cuerpo.id_paciente, dni }; }
    if (r.status !== 409) assert.fail(`no se pudo crear el paciente de prueba: ${r.status} ${JSON.stringify(r.cuerpo)}`);
  }
  assert.fail('no se encontró un DNI libre para el paciente de prueba');
}

async function crearCita(extra = {}) {
  const datos = { id_paciente: creados.pacientes[0], id_medico: medicoA.id_medico, id_sede: sedeA.id_sede, fecha_hora: fechaFutura(), motivo: `${marca} control`, ...extra };
  const r = await llamar('POST', '/api/citas', datos);
  if (r.status === 201) creados.citas.push(r.cuerpo.id_cita);
  return { r, datos };
}

async function conteos() {
  const [pacientes, citas] = await Promise.all([llamar('GET', '/api/pacientes'), llamar('GET', '/api/citas')]);
  return { pacientes: pacientes.cuerpo.length, citas: citas.cuerpo.length };
}

/** Borra lo creado por esta ejecución (primero las citas, luego los pacientes). Se puede llamar varias veces. */
async function limpiar() {
  while (creados.citas.length) { const id = creados.citas.pop(); await llamar('DELETE', `/api/citas/${id}`).catch(() => {}); }
  while (creados.pacientes.length) { const id = creados.pacientes.pop(); await llamar('DELETE', `/api/pacientes/${id}`).catch(() => {}); }
}

describe('PostgreSQL · pruebas de extremo a extremo del flujo anterior', { skip: OMITIR }, () => {
  before(async () => {
    const destino = new URL(conexionPruebas);
    if (!['127.0.0.1','localhost','[::1]'].includes(destino.hostname) || destino.search) {
      throw Error('TEST_E2E_DATABASE_URL debe indicar un PostgreSQL local aislado sin parámetros de conexión.');
    }
    mantenimiento = new Pool({ connectionString: destino.href });
    await mantenimiento.query(`CREATE DATABASE ${nombreBD}`);
    baseCreada = true;
    destino.pathname = '/' + nombreBD;
    process.env.DATABASE_URL = destino.href;
    bd = require(path.join(RAIZ, 'src/config/database.js'));
    for (const archivo of ['01_esquema_origen.sql','02_datos_prueba.sql','03_fragmentos.sql','06_optimizaciones.sql',
      'migraciones/07_identidad.sql','migraciones/08_profesionales.sql','migraciones/09_historial.sql',
      'migraciones/10_auditoria.sql','migraciones/11_reportes.sql','migraciones/12_busqueda_pacientes.sql',
      'migraciones/13_especialidad_normalizada.sql','migraciones/14_especialidad_historica.sql']) {
      await bd.query(await readFile(path.join(RAIZ,'sql',archivo),'utf8'));
    }
    // Los escenarios históricos eligen horas aleatorias de los siete días.
    await bd.query(`INSERT INTO medico_horario(id_medico,id_sede,dia,inicio_min,fin_min,intervalo_min)
      SELECT id_medico,id_sede,d,480,1200,15 FROM medico CROSS JOIN generate_series(1,7) d`);
    const { accesoHistorico } = require('../helpers/acceso-historico');
    const accesoPrueba=accesoHistorico();
    const app = require(path.join(RAIZ, 'src/app.js')).crearAplicacion(accesoPrueba);
    servidor = await new Promise((resolver) => { const s = app.listen(0, '127.0.0.1', () => resolver(s)); });
    url = `http://127.0.0.1:${servidor.address().port}`;
    const acceso = await llamar('POST', '/api/acceso/iniciar', {
      usuario: 'operador', clave: accesoPrueba.claveDe('operador')
    });
    assert.equal(acceso.status, 200);
    cookieSesion = acceso.cabeceras.get('set-cookie').split(';')[0];
    console.log(`# Base de datos: ${new URL(process.env.DATABASE_URL).hostname} · marca de esta ejecución: ${marca}`);

    const salud = await llamar('GET', '/health');
    assert.equal(salud.status, 200, 'No se pudo conectar con la base local de pruebas.');

    const sedes = (await llamar('GET', '/api/sedes')).cuerpo;
    const conMedicos = [];
    for (const s of sedes) { const m = (await llamar('GET', `/api/medicos?sede=${s.id_sede}`)).cuerpo; if (m.length) conMedicos.push({ sede: s, medico: m[0] }); }
    assert.ok(conMedicos.length >= 2, 'Se necesitan al menos dos sedes con médicos para estas pruebas');
    [{ sede: sedeA, medico: medicoA }, { sede: sedeB, medico: medicoB }] = conMedicos;

    base = await conteos();
    await crearPaciente();            // paciente propio que usan las pruebas de citas
  });

  after(async () => {
    try {
      if (cookieSesion) await limpiar();
    } finally {
      if (servidor) await new Promise((resolver) => servidor.close(resolver));
      if (bd) await bd.closePool();
      if (mantenimiento) {
        try { if (baseCreada) await mantenimiento.query(`DROP DATABASE ${nombreBD}`); }
        finally { await mantenimiento.end(); }
      }
    }
  });

  describe('lectura y contrato', () => {
    it('/health: servidor y base de datos responden', async () => {
      const r = await llamar('GET', '/health');
      assert.equal(r.cuerpo.status, 'OK'); assert.equal(r.cuerpo.base_de_datos, 'conectada');
    });
    it('las respuestas llevan CSP y no se guardan en caché', async () => {
      const r = await llamar('GET', '/api/sedes');
      assert.match(r.cabeceras.get('content-security-policy'), /script-src 'self'/); assert.equal(r.cabeceras.get('cache-control'), 'no-store');
    });
    it('sedes y médicos con el contrato documentado', async () => {
      assert.equal(claves((await llamar('GET', '/api/sedes')).cuerpo[0]), 'id_sede,nombre,region');
      const m = (await llamar('GET', `/api/medicos?sede=${sedeA.id_sede}`)).cuerpo;
      assert.equal(claves(m[0]), 'especialidad,id_especialidad,id_medico,id_sede,nombre,sede_nombre'); assert.ok(m.every((x) => x.id_sede === sedeA.id_sede));
      assert.equal((await llamar('GET', '/api/medicos?sede=999999')).status, 400);
      assert.equal((await llamar('GET', `/api/medicos/${sedeA.id_sede}`)).status, 404, 'la ruta ambigua fue retirada');
    });
    it('pacientes: la vista PÚBLICA es la predeterminada y la completa se pide de forma explícita', async () => {
      const publica = (await llamar('GET', '/api/pacientes')).cuerpo;
      assert.ok(publica.length > 0); assert.ok(publica.every((p) => p.dni === undefined && p.telefono === undefined));
      assert.equal(claves(publica[0]), 'apellidos,fecha_nacimiento,id_paciente,id_sede_registro,nombres,sede_nombre,sexo');
      const completa = (await llamar('GET', '/api/pacientes?vista=completa')).cuerpo;
      assert.ok(completa.every((p) => /^\d{8}$/.test(p.dni)));
      assert.equal((await llamar('GET', '/api/pacientes?vista=otra')).status, 400);
    });
    it('citas: contrato, filtros por sede, estado y límite', async () => {
      const todas = (await llamar('GET', '/api/citas')).cuerpo;
      assert.equal(claves(todas[0]), 'estado,fecha_hora,fragmento,id_cita,id_medico,id_paciente,id_sede,medico,motivo,paciente,sede_nombre');
      const deSede = (await llamar('GET', `/api/citas?id_sede=${sedeA.id_sede}`)).cuerpo;
      assert.ok(deSede.every((c) => c.id_sede === sedeA.id_sede) && new Set(deSede.map((c) => c.fragmento)).size <= 1, 'un solo fragmento');
      const programadas = (await llamar('GET', '/api/citas?estado=PROGRAMADA')).cuerpo;
      assert.ok(programadas.every((c) => c.estado === 'PROGRAMADA'));
      assert.ok((await llamar('GET', '/api/citas?limit=2')).cuerpo.length <= 2);
      for (const q of ['id_sede=999999', 'estado=XX', 'limit=0', 'limit=abc']) assert.equal((await llamar('GET', `/api/citas?${q}`)).status, 400, q);
    });
    it('la verificación de fragmentación en vivo está consistente', async () => {
      const v = (await llamar('GET', '/api/distribucion/verificacion')).cuerpo;
      assert.equal(v.horizontal.completo, true, 'la suma de fragmentos coincide con v_cita');
      assert.equal(v.horizontal.ids_duplicados, 0, 'ningún id_cita en dos fragmentos');
      assert.equal(v.horizontal.filas_fuera_de_criterio, 0, 'cada fila está en el fragmento de su sede');
      assert.equal(v.vertical.paridad_exacta, true, 'ningún paciente huérfano en los fragmentos verticales');
      assert.equal(v.consistente, true);
    });
  });

  describe('pacientes · fragmentación vertical', () => {
    let id, dni;
    before(async () => { ({ id, dni } = await crearPaciente()); });

    it('el paciente creado existe en ambos fragmentos (reconstrucción por vista completa)', async () => {
      const completa = (await llamar('GET', `/api/pacientes/${id}?vista=completa`)).cuerpo;
      assert.equal(completa.dni, dni); assert.equal(completa.telefono, '987654321'); assert.equal(completa.sede_nombre, sedeA.nombre);
      const publica = (await llamar('GET', `/api/pacientes/${id}`)).cuerpo;
      assert.equal(publica.dni, undefined); assert.equal(publica.nombres, 'Prueba Automatica');
    });
    it('PUT parcial: cambia lo enviado y respeta el resto', async () => {
      assert.equal((await llamar('PUT', `/api/pacientes/${id}`, { nombres: 'Prueba Actualizada' })).status, 200);
      const p = (await llamar('GET', `/api/pacientes/${id}?vista=completa`)).cuerpo;
      assert.equal(p.nombres, 'Prueba Actualizada'); assert.equal(p.apellidos, 'Backend Neon'); assert.equal(p.telefono, '987654321');
    });
    it('PUT con campos opcionales vacíos los BORRA en la base de datos', async () => {
      assert.equal((await llamar('PUT', `/api/pacientes/${id}`, { telefono: '', alergias: '' })).status, 200);
      const p = (await llamar('GET', `/api/pacientes/${id}?vista=completa`)).cuerpo;
      assert.equal(p.telefono, null); assert.equal(p.alergias, null); assert.equal(p.correo, 'e2e@prueba.pe');
    });
    it('editar solo campos públicos no toca los confidenciales', async () => {
      await llamar('PUT', `/api/pacientes/${id}`, { nombres: 'Solo Publico', apellidos: 'Backend Neon', fecha_nacimiento: '1992-03-15', sexo: 'F', id_sede_registro: sedeA.id_sede });
      const p = (await llamar('GET', `/api/pacientes/${id}?vista=completa`)).cuerpo;
      assert.equal(p.nombres, 'Solo Publico'); assert.equal(p.dni, dni); assert.equal(p.correo, 'e2e@prueba.pe');
    });
    it('un dato inválido se rechaza con 400 y la lista de errores', async () => {
      const r = await llamar('POST', '/api/pacientes', { nombres: '<img src=x onerror=1>', apellidos: '', fecha_nacimiento: 'x', sexo: 'Z', id_sede_registro: 999999, dni: '1' });
      assert.equal(r.status, 400); assert.ok(r.cuerpo.detalles.length >= 5);
    });
    it('ATOMICIDAD: un DNI duplicado devuelve 409 y NO deja ningún registro a medias', async () => {
      const antes = (await llamar('GET', '/api/pacientes')).cuerpo.length;
      const nombre = `Intruso${marca.replace(/[0-9]/g, 'x')}`;
      const r = await llamar('POST', '/api/pacientes', { nombres: nombre, apellidos: 'Duplicado', fecha_nacimiento: '1985-06-20', sexo: 'M', id_sede_registro: sedeA.id_sede, dni });
      assert.equal(r.status, 409); assert.match(r.cuerpo.error, /Conflicto de unicidad/); assert.equal(r.cuerpo.codigo_pg, '23505');
      const despues = (await llamar('GET', '/api/pacientes')).cuerpo;
      assert.equal(despues.length, antes, 'la cantidad de pacientes no cambió');
      assert.ok(!despues.some((p) => p.nombres === nombre), 'no quedó ningún paciente con el nombre del intento fallido');
      assert.equal((await llamar('GET', '/api/distribucion/verificacion')).cuerpo.vertical.paridad_exacta, true);
    });
    it('PUT atómico: si el fragmento sensible falla, el cambio del público se revierte', async () => {
      const otro = await crearPaciente();
      const r = await llamar('PUT', `/api/pacientes/${id}`, { nombres: 'NoDebeQuedar', dni: otro.dni });
      assert.equal(r.status, 409);
      assert.equal((await llamar('GET', `/api/pacientes/${id}`)).cuerpo.nombres, 'Solo Publico');
    });
    it('404 y 400 en casos inexistentes o con id inválido', async () => {
      assert.equal((await llamar('GET', '/api/pacientes/2147483000')).status, 404);
      assert.equal((await llamar('PUT', '/api/pacientes/2147483000', { nombres: 'X' })).status, 404);
      assert.equal((await llamar('DELETE', '/api/pacientes/2147483000')).status, 404);
      assert.equal((await llamar('GET', '/api/pacientes/abc')).status, 400);
    });
  });

  describe('citas · fragmentación horizontal y reglas de negocio', () => {
    it('se enruta al fragmento de cada sede', async () => {
      const a = await crearCita(); assert.equal(a.r.status, 201); assert.equal(a.r.cuerpo.estado, 'PROGRAMADA');
      const b = await crearCita({ id_sede: sedeB.id_sede, id_medico: medicoB.id_medico });
      assert.equal(b.r.status, 201); assert.notEqual(a.r.cuerpo.fragmento, b.r.cuerpo.fragmento);
      assert.equal((await llamar('GET', `/api/citas/${a.r.cuerpo.id_cita}`)).cuerpo.fragmento, a.r.cuerpo.fragmento);
      const enSede = (await llamar('GET', `/api/citas?id_sede=${sedeB.id_sede}`)).cuerpo;
      assert.ok(enSede.some((c) => c.id_cita === b.r.cuerpo.id_cita) && !enSede.some((c) => c.id_cita === a.r.cuerpo.id_cita));
    });
    it('una cita ATENDIDA retroactiva puede estar en el pasado; una PROGRAMADA en el pasado se rechaza', async () => {
      const retro = await crearCita({ estado: 'ATENDIDA', fecha_hora: fechaPasada() });
      assert.equal(retro.r.status, 201); assert.equal((await llamar('GET', `/api/citas/${retro.r.cuerpo.id_cita}`)).cuerpo.estado, 'ATENDIDA');
      const pasada = await crearCita({ fecha_hora: fechaPasada() });
      assert.equal(pasada.r.status, 400); assert.match(pasada.r.cuerpo.error, /ya pasó/);
    });
    it('médico de otra sede, paciente o médico inexistentes y datos inválidos', async () => {
      const otraSede = await crearCita({ id_medico: medicoB.id_medico });
      assert.equal(otraSede.r.status, 400); assert.match(otraSede.r.cuerpo.error, /^Inconsistencia de fragmentación/);
      assert.equal((await crearCita({ id_paciente: 2147483000 })).r.status, 404);
      assert.equal((await crearCita({ id_medico: 2147483000 })).r.status, 404);
      assert.equal((await crearCita({ id_sede: 999999 })).r.status, 400);
      assert.equal((await crearCita({ fecha_hora: '2030-02-30 10:00:00' })).r.status, 400);
    });
    it('el mismo médico no puede tener dos citas activas a la misma hora (409)', async () => {
      const primera = await crearCita(); assert.equal(primera.r.status, 201);
      const segunda = await crearCita({ fecha_hora: primera.datos.fecha_hora, motivo: `${marca} choque` });
      assert.equal(segunda.r.status, 409); assert.equal(segunda.r.cuerpo.codigo_pg,'23P01');
    });
    it('editar una cita PROGRAMADA: fecha, motivo y médico de la misma sede; la sede no cambia', async () => {
      const { r } = await crearCita(); const id = r.cuerpo.id_cita;
      const nuevaFecha = fechaFutura();
      const put = await llamar('PUT', `/api/citas/${id}`, { fecha_hora: nuevaFecha, motivo: `${marca} editada` });
      assert.equal(put.status, 200); assert.deepEqual(put.cuerpo.cambios.sort(), ['fecha_hora', 'motivo']);
      const leida = (await llamar('GET', `/api/citas/${id}`)).cuerpo;
      assert.equal(leida.fecha_hora, nuevaFecha); assert.equal(leida.motivo, `${marca} editada`);
      const sinCambios = await llamar('PUT', `/api/citas/${id}`, { motivo: `${marca} editada` });
      assert.deepEqual(sinCambios.cuerpo.cambios, []);
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { id_sede: sedeB.id_sede })).status, 400);
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { id_medico: medicoB.id_medico })).status, 400);
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { fecha_hora: fechaPasada() })).status, 400);
    });
    it('transiciones: PROGRAMADA → ATENDIDA queda cerrada (409 al cambiarla o editarla)', async () => {
      const { r } = await crearCita(); const id = r.cuerpo.id_cita;
      const atender = await llamar('PUT', `/api/citas/${id}`, { estado: 'ATENDIDA', motivo: `${marca} evaluación completada` });
      assert.equal(atender.status, 200); assert.equal(atender.cuerpo.estado, 'ATENDIDA');
      const cancelar = await llamar('PUT', `/api/citas/${id}`, { estado: 'CANCELADA' });
      assert.equal(cancelar.status, 409); assert.match(cancelar.cuerpo.error, /registro cerrado/);
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { motivo: 'tarde' })).status, 409);
    });
    it('transiciones: CANCELADA solo se edita al reprogramarla con una fecha futura', async () => {
      const { r } = await crearCita(); const id = r.cuerpo.id_cita;
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { estado: 'CANCELADA', motivo: `${marca} cancelada` })).status, 200);
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { motivo: 'editar cancelada' })).status, 409);
      assert.equal((await llamar('PUT', `/api/citas/${id}`, { estado: 'ATENDIDA' })).status, 409);
      const pasada = await llamar('PUT', `/api/citas/${id}`, { estado: 'PROGRAMADA', fecha_hora: fechaPasada() });
      assert.equal(pasada.status, 400); assert.match(pasada.cuerpo.error, /ya pasó/);
      const ok = await llamar('PUT', `/api/citas/${id}`, { estado: 'PROGRAMADA', fecha_hora: fechaFutura(), motivo: `${marca} reprogramada` });
      assert.equal(ok.status, 200); assert.equal((await llamar('GET', `/api/citas/${id}`)).cuerpo.estado, 'PROGRAMADA');
    });
    it('eliminar una cita la quita de su fragmento', async () => {
      const { r } = await crearCita(); const id = r.cuerpo.id_cita;
      const del = await llamar('DELETE', `/api/citas/${id}`);
      assert.equal(del.status, 200); assert.equal(del.cuerpo.fragmento, r.cuerpo.fragmento);
      creados.citas = creados.citas.filter((c) => c !== id);
      assert.equal((await llamar('GET', `/api/citas/${id}`)).status, 404);
      assert.equal((await llamar('DELETE', `/api/citas/${id}`)).status, 404);
    });
  });

  describe('integridad referencial entre fragmentos', () => {
    it('un paciente con citas no se puede eliminar (409 con la explicación) y sí cuando ya no tiene', async () => {
      const { id } = await crearPaciente();
      const c = await crearCita({ id_paciente: id });
      assert.equal(c.r.status, 201);
      const bloqueado = await llamar('DELETE', `/api/pacientes/${id}`);
      assert.equal(bloqueado.status, 409); assert.match(bloqueado.cuerpo.error, /tiene 1 cita\(s\)/);
      assert.equal((await llamar('GET', `/api/pacientes/${id}`)).status, 200, 'el paciente sigue existiendo');
      assert.equal((await llamar('DELETE', `/api/citas/${c.r.cuerpo.id_cita}`)).status, 200);
      creados.citas = creados.citas.filter((x) => x !== c.r.cuerpo.id_cita);
      assert.equal((await llamar('DELETE', `/api/pacientes/${id}`)).status, 200);
      creados.pacientes = creados.pacientes.filter((x) => x !== id);
      assert.equal((await llamar('GET', `/api/pacientes/${id}?vista=completa`)).status, 404, 'se eliminó de ambos fragmentos (ON DELETE CASCADE)');
    });
  });

  describe('limpieza', () => {
    it('al borrar lo creado, la base queda EXACTAMENTE como estaba y sigue consistente', async () => {
      await limpiar();
      const final = await conteos();
      assert.deepEqual(final, base, 'mismos pacientes y citas que antes de empezar');
      assert.equal((await llamar('GET', '/api/distribucion/verificacion')).cuerpo.consistente, true);
    });
  });
});
