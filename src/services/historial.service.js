const repo = require('../repositories/historial.repository');
const { httpError, validarId } = require('../middlewares/validators');
const { texto, fecha, idOpcional } = require('./parametros');
const { exigirSede } = require('../middlewares/permisos');

function contenido(datos) {
  return {
    sintomas: texto(datos.sintomas, 'Los síntomas', 2000),
    diagnostico: texto(datos.diagnostico, 'El diagnóstico', 2000, true),
    tratamiento: texto(datos.tratamiento, 'El tratamiento', 2000),
    observaciones: texto(datos.observaciones, 'Las observaciones', 2000),
    seguimiento: texto(datos.seguimiento, 'El seguimiento', 2000)
  };
}

const ERRORES = {
  cita: [404, 'La cita no está disponible en tu agenda para registrar una atención.'],
  paciente: [400, 'El paciente seleccionado no corresponde a la cita.'],
  futura: [400, 'Solo puedes registrar una atención desde la hora de la cita.'],
  duplicada: [409, 'Esta cita ya tiene una atención registrada.'],
  atencion: [404, 'No se encontró la atención.'],
  version: [409, 'La atención cambió. Vuelve a abrirla antes de guardar.']
};

function responder(resultado) {
  if (resultado.error) throw httpError(...ERRORES[resultado.error]);
  return resultado;
}

async function pacientes(cuenta, q) { return repo.pacientes(cuenta, texto(q, 'La búsqueda', 160)); }

async function listar(cuenta, query) {
  const idPaciente = validarId(query.paciente, 'Paciente');
  const idSede = idOpcional(query.sede, 'Sede');
  const idMedico = idOpcional(query.medico, 'Profesional');
  if (idSede) exigirSede(cuenta, idSede);
  if (idMedico && idMedico !== cuenta.id_medico) throw httpError(403, 'Solo puedes consultar tus propias atenciones.');
  const inicio = query.inicio ? fecha(query.inicio, 'el inicio') : null;
  const fin = query.fin ? fecha(query.fin, 'el fin') : null;
  if (inicio && fin && fin < inicio) throw httpError(400, 'La fecha final debe ser posterior o igual a la inicial.');
  const filas = await repo.listar(cuenta, { idPaciente, inicio, fin, desde: idOpcional(query.desde, 'Página') });
  return { filas: filas.slice(0,50), siguiente: filas.length > 50 ? filas[49].id_atencion : null };
}

async function obtener(cuenta, id) {
  return responder(await repo.obtener(cuenta, id) || { error: 'atencion' });
}

async function registrar(cuenta, datos = {}) {
  return responder(await repo.registrar(cuenta, {
    ...contenido(datos), idCita: validarId(datos.id_cita, 'Cita'), idPaciente: validarId(datos.id_paciente, 'Paciente')
  }));
}

async function corregir(cuenta, id, datos = {}) {
  return responder(await repo.corregir(cuenta, id, {
    ...contenido(datos), version: validarId(datos.version, 'Versión'),
    justificacion: texto(datos.justificacion, 'El motivo de la corrección', 300, true)
  }));
}

module.exports = { pacientes, listar, obtener, registrar, corregir };
