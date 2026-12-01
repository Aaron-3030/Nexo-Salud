// Repositorios: el SQL REAL ejecutado sobre SQLite en memoria (restricciones, vistas y cascada incluidas).
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sqlite = require('../helpers/sqlite');

const OMITIR = sqlite.disponible ? false : sqlite.motivoDeOmision;
const RAIZ = path.join(__dirname, '..', '..');
const rechaza = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

describe('repositorios sobre SQLite', { skip: OMITIR }, () => {
  let h, cita, paciente, medico, distribucion;
  before(() => {
    h = sqlite.crear();
    cita = require(path.join(RAIZ, 'src/repositories/cita.repository.js'));
    paciente = require(path.join(RAIZ, 'src/repositories/paciente.repository.js'));
    medico = require(path.join(RAIZ, 'src/repositories/medico.repository.js'));
    distribucion = require(path.join(RAIZ, 'src/repositories/distribucion.repository.js'));
  });
  beforeEach(() => h.reiniciar());

  describe('citas · lectura', () => {
    it('sin filtros une los tres fragmentos con nombres y sede', async () => {
      const r = await cita.obtenerTodas();
      assert.equal(r.length, 10);
      const lima = r.find((c) => c.id_cita === 1001);
      assert.equal(lima.sede_nombre, 'Sede Lima'); assert.equal(lima.paciente, 'Luis Rojas'); assert.equal(lima.medico, 'Iván Cruz'); assert.equal(lima.fragmento, 'cita_lima');
      for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].fecha_hora >= r[i].fecha_hora);
    });
    it('con una sede ejecuta la consulta SOLO sobre ese fragmento', async () => {
      h.capturadas.length = 0;
      const r = await cita.obtenerTodas({ idSede: 2 });
      assert.deepEqual(r.map((c) => c.id_cita).sort(), [1001, 1002, 1003]);
      assert.ok(h.capturadas[0].sql.includes('cita_lima') && !h.capturadas[0].sql.includes('cita_ica') && !h.capturadas[0].sql.includes('cita_arequipa'));
    });
    it('estado y límite', async () => {
      assert.equal((await cita.obtenerTodas({ estado: 'CANCELADA' })).length, 1);
      assert.equal((await cita.obtenerTodas({ idSede: 1, estado: 'PROGRAMADA' })).length, 2);
      assert.equal((await cita.obtenerTodas({ limit: 3 })).length, 3);
      assert.equal((await cita.obtenerTodas({ limit: 'abc' })).length, 10);
    });
    it('la página siguiente usa fecha e ID para desempatar citas al mismo tiempo', async () => {
      const fecha_hora = '2040-06-01 09:00:00';
      const primeraId = await cita.insertarEnFragmento('cita_ica', { id_paciente: 1, id_sede: 1, id_medico: 1, fecha_hora, motivo: 'Primera' });
      const segundaId = await cita.insertarEnFragmento('cita_ica', { id_paciente: 1, id_sede: 1, id_medico: 2, fecha_hora, motivo: 'Segunda' });
      const filtros = { limit: 1, idSede: 1, estado: 'PROGRAMADA' };
      const [primera] = await cita.obtenerTodas(filtros);
      const [segunda] = await cita.obtenerTodas({ ...filtros, antesDe: { fechaHora: primera.fecha_hora, idCita: primera.id_cita } });
      assert.equal(primera.id_cita, segundaId);
      assert.equal(segunda.id_cita, primeraId);
    });
    it('obtenerPorId, localizarFragmento y contarPorPaciente', async () => {
      assert.equal((await cita.obtenerPorId(1001)).fragmento, 'cita_lima');
      assert.equal(await cita.obtenerPorId(987654), null);
      assert.deepEqual(await cita.localizarFragmento(2001), { fragmento: 'cita_arequipa', id_sede: 3 });
      assert.equal(await cita.localizarFragmento(5555), null);
      const c = await cita.contarPorPaciente(1);
      assert.equal(c.find((x) => x.fragmento === 'cita_ica').total, 2); assert.equal(c.find((x) => x.fragmento === 'cita_lima').total, 0);
    });
  });

  describe('citas · escritura y restricciones', () => {
    const nueva = { id_paciente: 1, id_medico: 3, id_sede: 1, fecha_hora: '2040-01-01 10:00:00', motivo: 'Nueva' };
    it('INSERT guarda el estado enviado (PROGRAMADA por defecto)', async () => {
      const a = await cita.insertarEnFragmento('cita_ica', nueva);
      const b = await cita.insertarEnFragmento('cita_ica', { ...nueva, id_medico: 2, estado: 'ATENDIDA' });
      assert.equal((await cita.obtenerPorId(a)).estado, 'PROGRAMADA'); assert.equal((await cita.obtenerPorId(b)).estado, 'ATENDIDA');
    });
    it('UPDATE dinámico: solo cambia las columnas enviadas y descarta las no permitidas', async () => {
      const antes = await cita.obtenerPorId(1);
      assert.equal(await cita.actualizarEnFragmento('cita_ica', 1, { motivo: 'Editado', fecha_hora: undefined, id_sede: 3, id_cita: 99 }), true);
      const despues = await cita.obtenerPorId(1);
      assert.equal(despues.motivo, 'Editado'); assert.equal(despues.fecha_hora, antes.fecha_hora); assert.equal(despues.id_sede, 1); assert.equal(despues.id_cita, 1);
      assert.equal(await cita.actualizarEnFragmento('cita_ica', 777, { motivo: 'x' }), false);
    });
    it('la clave foránea compuesta impide asignar un médico de otra sede', async () => {
      assert.ok(await rechaza(() => cita.actualizarEnFragmento('cita_ica', 1, { id_medico: 4 })));
      assert.equal(await cita.actualizarEnFragmento('cita_ica', 1, { id_medico: 3 }), true);
    });
    it('el índice único parcial impide dos citas activas del médico a la misma hora (23505)', async () => {
      await cita.insertarEnFragmento('cita_ica', nueva);
      const e = await rechaza(() => cita.insertarEnFragmento('cita_ica', { ...nueva, id_paciente: 4 }));
      assert.equal(e.code, '23505'); assert.equal(e.constraint, 'uq_cita_ica_medico_hora');
    });
    it('el CHECK de cada fragmento impide guardar una cita de otra sede', async () => {
      const e = await rechaza(() => cita.insertarEnFragmento('cita_ica', { ...nueva, id_sede: 2, id_medico: 4 }));
      assert.ok(e);
    });
    it('eliminar devuelve true y luego false', async () => {
      assert.equal(await cita.eliminarEnFragmento('cita_lima', 1001), true); assert.equal(await cita.eliminarEnFragmento('cita_lima', 1001), false);
    });
  });

  describe('pacientes', () => {
    it('la vista pública no contiene datos confidenciales y la completa los reconstruye', async () => {
      const publica = await paciente.obtenerSoloPublicos();
      assert.equal(publica.length, 8); assert.ok(publica.every((p) => p.dni === undefined && p.sede_nombre));
      const completa = await paciente.obtenerReconstruidos();
      assert.equal(completa[0].dni, '10000001'); assert.equal((await paciente.obtenerPorId(3)).telefono, null);
    });
    it('busca y pagina sin cruzar la separación entre filiación y DNI', async () => {
      assert.deepEqual((await paciente.obtenerSoloPublicos({ limit: 2, despuesDe: 2 })).map((p) => p.id_paciente), [3, 4]);
      assert.equal((await paciente.obtenerSoloPublicos({ q: 'LUIS ROJAS' }))[0].id_paciente, 2);
      assert.deepEqual(await paciente.obtenerSoloPublicos({ q: '10000002' }), []);
      assert.equal((await paciente.obtenerReconstruidos({ q: '10000002', limit: 1 }))[0].id_paciente, 2);
      assert.deepEqual(await paciente.obtenerReconstruidos({ q: '10000002', limit: 1, despuesDe: 2 }), []);
      assert.deepEqual(await paciente.obtenerSoloPublicos({ q: '%_!' }), []);
    });
    it('UPDATE: null borra, undefined conserva', async () => {
      await paciente.actualizarSensible(h, 1, { telefono: null, alergias: undefined });
      const p = await paciente.obtenerPorId(1);
      assert.equal(p.telefono, null); assert.equal(p.alergias, 'Polen'); assert.equal(p.correo, 'ana@x.pe');
    });
    it('un null en una columna obligatoria NO se ignora: la BD lo rechaza', async () => {
      assert.ok(await rechaza(() => paciente.actualizarPublico(h, 1, { nombres: null })));
    });
    it('sin cambios devuelve 1 si existe y 0 si no', async () => {
      assert.equal(await paciente.actualizarSensible(h, 1, {}), 1); assert.equal(await paciente.actualizarSensible(h, 999, {}), 0);
    });
    it('el DNI es único (23505)', async () => {
      const e = await rechaza(() => paciente.actualizarSensible(h, 1, { dni: '10000002' }));
      assert.equal(e.code, '23505'); assert.equal(e.constraint, 'uq_paciente_sensible_dni');
    });
    it('eliminar con citas lo impide la clave foránea; sin citas borra en cascada', async () => {
      assert.ok(await rechaza(() => paciente.eliminar(2)));
      const nuevo = await h.tx(async (c) => { const id = await paciente.insertarPublico(c, { nombres: 'Teo', apellidos: 'Gil', fecha_nacimiento: '1999-09-09', sexo: 'M', id_sede_registro: 1 }); await paciente.insertarSensible(c, id, { dni: '44444444', telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null }); return id; });
      assert.equal(await paciente.eliminar(nuevo), true);
      assert.equal(h.db.prepare('SELECT COUNT(*) c FROM paciente_sensible WHERE id_paciente = ?').get(nuevo).c, 0);
      assert.equal(await paciente.eliminar(nuevo), false);
    });
    it('eliminar dentro de una transacción se deshace con el ROLLBACK', async () => {
      const id = await h.tx((c) => paciente.insertarPublico(c, { nombres: 'Teo', apellidos: 'Gil', fecha_nacimiento: '1999-09-09', sexo: 'M', id_sede_registro: 1 }).then(async (i) => { await paciente.insertarSensible(c, i, { dni: '44444444', telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null }); return i; }));
      await rechaza(() => h.tx(async (c) => { await paciente.eliminar(id, c); throw new Error('forzar rollback'); }));
      assert.equal(await paciente.existe(h, id), true);
    });
  });

  describe('médicos y distribución', () => {
    it('médicos con nombre unido y sede', async () => {
      assert.equal((await medico.obtenerTodos()).length, 9);
      assert.deepEqual((await medico.obtenerPorSede(1)).map((m) => m.sede_nombre), ['Sede Ica', 'Sede Ica', 'Sede Ica']);
      const d = await medico.obtenerPorId(3); assert.equal(d.nombre, 'Pedro Quispe'); assert.equal(d.nombres, 'Pedro');
    });
    it('datos sanos: la verificación en vivo es consistente', async () => {
      const v = await distribucion.verificarFragmentacionEnVivo();
      assert.equal(v.consistente, true); assert.equal(v.horizontal.suma_fragmentos, 10); assert.equal(v.horizontal.total_vista, 10);
    });
    it('detecta un id_cita repetido entre fragmentos', async () => {
      h.db.exec(`INSERT INTO cita_lima VALUES (1,2,4,2,'2040-05-05 09:00:00','Repetido','PROGRAMADA')`);
      const v = await distribucion.verificarFragmentacionEnVivo();
      assert.equal(v.horizontal.ids_duplicados, 1); assert.equal(v.consistente, false);
    });
    it('detecta una fila fuera del criterio de su fragmento', async () => {
      h.db.exec('PRAGMA ignore_check_constraints = 1');
      h.db.exec(`INSERT INTO cita_ica VALUES (3000,1,4,2,'2040-02-01 09:00:00','Fuera de lugar','PROGRAMADA')`);
      h.db.exec('PRAGMA ignore_check_constraints = 0');
      const v = await distribucion.verificarFragmentacionEnVivo();
      assert.equal(v.horizontal.filas_fuera_de_criterio, 1); assert.equal(v.consistente, false);
    });
    it('detecta pacientes huérfanos aunque los conteos coincidan (el conteo solo no lo vería)', async () => {
      h.db.exec('PRAGMA foreign_keys = OFF');
      h.db.exec(`INSERT INTO paciente_publico (id_paciente,nombres,apellidos,fecha_nacimiento,sexo,id_sede_registro) VALUES (50,'Sin','Sensible','2000-01-01','M',1)`);
      h.db.exec(`INSERT INTO paciente_sensible VALUES (99,'99999999',NULL,NULL,NULL,NULL,NULL)`);
      const conteo = Object.fromEntries((await distribucion.obtenerEstadisticasFragmentos()).map((x) => [x.tabla, x.filas]));
      assert.equal(conteo.paciente_publico, conteo.paciente_sensible);
      const v = await distribucion.verificarFragmentacionEnVivo();
      assert.equal(v.vertical.publicos_sin_sensible, 1); assert.equal(v.vertical.sensibles_sin_publico, 1); assert.equal(v.vertical.paridad_exacta, false);
    });
  });
});
