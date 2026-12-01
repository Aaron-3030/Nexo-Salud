// Servicios con el SQL real sobre SQLite: transacciones, atomicidad y reglas de negocio.
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sqlite = require('../helpers/sqlite');

const OMITIR = sqlite.disponible ? false : sqlite.motivoDeOmision;
const RAIZ = path.join(__dirname, '..', '..');
const rechaza = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const sinConfidenciales = { telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null };

describe('servicios sobre SQLite', { skip: OMITIR }, () => {
  let h, citas, pacientes, cuenta;
  before(() => {
    h = sqlite.crear();
    citas = require(path.join(RAIZ, 'src/services/cita.service.js'));
    pacientes = require(path.join(RAIZ, 'src/services/paciente.service.js'));
    cuenta = (sql, ...p) => h.db.prepare(sql).get(...p).c;
  });
  beforeEach(() => h.reiniciar());

  describe('pacientes · transacciones atómicas', () => {
    const nuevo = (extra) => ({ nombres: 'Dup', apellidos: 'Licado', fecha_nacimiento: '2000-01-01', sexo: 'M', id_sede_registro: 1, dni: '10000001', ...sinConfidenciales, ...extra });
    it('registrar con DNI duplicado hace ROLLBACK: no queda fila huérfana en el fragmento público', async () => {
      const antes = cuenta('SELECT COUNT(*) c FROM paciente_publico');
      const e = await rechaza(() => pacientes.registrarPaciente(nuevo()));
      assert.equal(e.code, '23505');
      assert.equal(cuenta('SELECT COUNT(*) c FROM paciente_publico'), antes);
      assert.equal(cuenta(`SELECT COUNT(*) c FROM paciente_publico WHERE nombres = 'Dup'`), 0);
    });
    it('registrar correctamente escribe en ambos fragmentos', async () => {
      const { id_paciente } = await pacientes.registrarPaciente(nuevo({ dni: '77777777', telefono: '987654321' }));
      assert.equal((await pacientes.obtenerPacientePorId(id_paciente)).telefono, '987654321');
      assert.equal((await pacientes.obtenerPacientePorId(id_paciente, { soloPublico: true })).dni, undefined);
    });
    it('actualizar es atómico: si falla el fragmento sensible, se revierte el público', async () => {
      const e = await rechaza(() => pacientes.actualizarPaciente(1, { nombres: 'NO DEBE QUEDAR', dni: '10000002' }));
      assert.equal(e.code, '23505');
      assert.equal((await pacientes.obtenerPacientePorId(1)).nombres, 'Ana');
    });
    it('actualizar con teléfono null lo borra y deja lo ausente intacto; un paciente inexistente da 404', async () => {
      await pacientes.actualizarPaciente(1, { nombres: 'Ana María', telefono: null });
      const p = await pacientes.obtenerPacientePorId(1);
      assert.equal(p.nombres, 'Ana María'); assert.equal(p.telefono, null); assert.equal(p.alergias, 'Polen');
      assert.equal((await rechaza(() => pacientes.actualizarPaciente(999, { nombres: 'X' }))).status, 404);
    });
    it('eliminar con citas explica cuántas y dónde; sin citas elimina en cascada', async () => {
      const e = await rechaza(() => pacientes.eliminarPaciente(1));
      assert.equal(e.status, 409); assert.match(e.message, /Ana Pérez.*2 cita\(s\).*2 en Sede Ica/);
      const { id_paciente } = await pacientes.registrarPaciente(nuevo({ dni: '88888888' }));
      assert.equal((await pacientes.eliminarPaciente(id_paciente)).ok, true);
      assert.equal(cuenta('SELECT COUNT(*) c FROM paciente_sensible WHERE id_paciente = ?', id_paciente), 0);
    });
  });

  describe('citas · reglas de negocio con SQL real', () => {
    const nueva = (extra) => ({ id_paciente: 1, id_medico: 3, id_sede: 1, fecha_hora: sqlite.fechaFutura(5, '09:00:00'), motivo: 'Prueba', ...extra });
    it('registra en el fragmento de la sede y respeta el estado enviado', async () => {
      const a = await citas.registrarCita(nueva());
      assert.equal(a.fragmento, 'cita_ica'); assert.equal(a.estado, 'PROGRAMADA');
      const b = await citas.registrarCita(nueva({ id_sede: 2, id_medico: 4, estado: 'ATENDIDA', fecha_hora: sqlite.fechaFutura(-30) }));
      assert.equal(b.fragmento, 'cita_lima'); assert.equal(cuenta('SELECT COUNT(*) c FROM cita_lima WHERE estado = ?', 'ATENDIDA'), 2);
    });
    it('rechaza la PROGRAMADA en el pasado, el médico de otra sede y un choque de horario', async () => {
      assert.match((await rechaza(() => citas.registrarCita(nueva({ fecha_hora: sqlite.fechaFutura(-2) })))).message, /ya pasó/);
      assert.match((await rechaza(() => citas.registrarCita(nueva({ id_sede: 2 })))).message, /^Inconsistencia de fragmentación/);
      await citas.registrarCita(nueva());
      assert.equal((await rechaza(() => citas.registrarCita(nueva()))).code, '23505');
    });
    it('actualizar localiza la cita con UNA consulta y hace UN solo UPDATE', async () => {
      const { id_cita } = await citas.registrarCita(nueva());
      h.capturadas.length = 0;
      const r = await citas.actualizarCita(id_cita, { estado: 'ATENDIDA', motivo: 'Evaluación completada' });
      assert.deepEqual(r.cambios.sort(), ['estado', 'motivo']);
      assert.equal(h.capturadas.filter((c) => /^SELECT/.test(c.sql)).length, 1); assert.equal(h.capturadas.filter((c) => /^UPDATE/.test(c.sql)).length, 1);
    });
    it('una cita ATENDIDA es un registro cerrado', async () => {
      const { id_cita } = await citas.registrarCita(nueva());
      await citas.actualizarCita(id_cita, { estado: 'ATENDIDA' });
      assert.equal((await rechaza(() => citas.actualizarCita(id_cita, { estado: 'CANCELADA' }))).status, 409);
      assert.equal((await rechaza(() => citas.actualizarCita(id_cita, { motivo: 'tarde' }))).status, 409);
    });
    it('dos actualizaciones simultáneas no pueden cerrar la cita con estados incompatibles', async () => {
      const { id_cita } = await citas.registrarCita(nueva());
      const resultados = await Promise.allSettled([
        citas.actualizarCita(id_cita, { estado: 'ATENDIDA' }),
        citas.actualizarCita(id_cita, { estado: 'CANCELADA' })
      ]);
      assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
      const fallo = resultados.find((r) => r.status === 'rejected');
      assert.equal(fallo.reason.status, 409);
      assert.match(fallo.reason.message, /cambió mientras la editabas/);
      const exito = resultados.find((r) => r.status === 'fulfilled');
      assert.equal((await citas.obtenerCitaPorId(id_cita)).estado, exito.value.estado);
    });
    it('reprogramar una CANCELADA con fecha futura; sobre un horario ocupado lo frena el índice único', async () => {
      assert.equal((await citas.actualizarCita(2, { estado: 'PROGRAMADA' })).estado, 'PROGRAMADA');
      h.db.exec(`INSERT INTO cita_ica (id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado) VALUES (51,4,3,1,'${sqlite.fechaFutura(30)}','Cancelada','CANCELADA')`);
      await citas.registrarCita(nueva({ fecha_hora: sqlite.fechaFutura(30) }));
      assert.equal((await rechaza(() => citas.actualizarCita(51, { estado: 'PROGRAMADA' }))).code, '23505');
    });
    it('eliminar localiza el fragmento con una consulta y ejecuta un DELETE', async () => {
      h.capturadas.length = 0;
      assert.equal((await citas.eliminarCita(1001)).fragmento, 'cita_lima');
      assert.equal(h.capturadas.length, 2); assert.match(h.capturadas[1].sql, /^DELETE/);
      assert.equal((await rechaza(() => citas.eliminarCita(1001))).status, 404);
    });
  });
});
