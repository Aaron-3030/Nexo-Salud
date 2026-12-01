// =====================================================================
// BD-CLINICA · Capa de Servicios (Lógica de Negocio)
// Archivo: src/services/cita.service.js
// Propósito: Reglas de negocio y ENRUTAMIENTO DINÁMICO de citas hacia los fragmentos
//            horizontales correspondientes según la sede de atención (id_sede)
//
// Las reglas de estado y de fechas viven en reglas-cita.js (funciones puras).
// Este servicio las combina con las consultas a la BD.
// =====================================================================

const citaRepo = require('../repositories/cita.repository');
const medicoRepo = require('../repositories/medico.repository');
const pacienteRepo = require('../repositories/paciente.repository');
const { httpError } = require('../middlewares/validators');
const reglas = require('./reglas-cita');

/**
 * Consulta citas consolidadas. Sin filtros devuelve la unión de los tres
 * fragmentos (completitud del particionamiento horizontal). Con `idSede`
 * la consulta se dirige solo al fragmento de esa sede.
 *
 * @param {object} [filtros]
 * @param {number} [filtros.idSede]
 * @param {string} [filtros.estado]
 * @param {number} [filtros.limit]
 * @param {object} [filtros.antesDe]
 */
async function listarCitas(filtros = {}) {
  return await citaRepo.obtenerTodas(filtros);
}

/**
 * Obtiene una cita por ID (con el fragmento en el que vive).
 */
async function obtenerCitaPorId(idCita) {
  const cita = await citaRepo.obtenerPorId(idCita);
  if (!cita) {
    throw httpError(404, `No se encontró ninguna cita con el ID ${idCita} en ninguno de los fragmentos horizontales.`);
  }
  return cita;
}

/**
 * Verifica que un médico exista y pertenezca a la sede indicada.
 * @returns {Promise<object>} El médico.
 */
async function exigirMedicoDeLaSede(idMedico, idSede) {
  const medico = await medicoRepo.obtenerPorId(idMedico);
  if (!medico) {
    throw httpError(404, `El médico con ID ${idMedico} no existe.`);
  }
  if (medico.id_sede !== Number(idSede)) {
    throw httpError(400, `Inconsistencia de fragmentación: El médico ${medico.nombre} pertenece a la sede ${medico.id_sede} (${medico.sede_nombre}), pero la cita corresponde a la sede ${idSede}.`);
  }
  return medico;
}

/**
 * Verifica que un paciente exista leyendo solo el fragmento público
 * (una cita no necesita ningún dato sensible del paciente).
 */
async function exigirPaciente(idPaciente) {
  const paciente = await pacienteRepo.obtenerPublicoPorId(idPaciente);
  if (!paciente) {
    throw httpError(404, `El paciente con ID ${idPaciente} no está registrado.`);
  }
  return paciente;
}

/**
 * REGISTRO EN FRAGMENTO HORIZONTAL:
 * 1. Resuelve el nombre de la tabla de destino mediante la lista blanca fija.
 * 2. Aplica la regla de fechas (una cita PROGRAMADA no puede estar en el pasado).
 * 3. Verifica que el paciente exista y que el médico pertenezca a la misma sede de la cita.
 * 4. Ejecuta la inserción en la tabla particionada (cita_ica, cita_lima o cita_arequipa)
 *    guardando el estado indicado (PROGRAMADA si no se envía).
 *
 * El choque de horario del médico lo detecta la propia BD con un índice único
 * parcial, lo que es seguro frente a peticiones simultáneas.
 */
async function registrarCita(payload) {
  const nombreTabla = citaRepo.obtenerNombreTablaPorSede(payload.id_sede);
  if (!nombreTabla) {
    throw httpError(400, `La sede ${payload.id_sede} no cuenta con un fragmento horizontal configurado.`);
  }

  const estado = payload.estado || 'PROGRAMADA';

  const errorDeNegocio = reglas.validarCreacion({ estado, fecha_hora: payload.fecha_hora });
  if (errorDeNegocio) {
    throw httpError(errorDeNegocio.status, errorDeNegocio.mensaje);
  }

  await exigirPaciente(payload.id_paciente);
  await exigirMedicoDeLaSede(payload.id_medico, payload.id_sede);

  const idCita = await citaRepo.insertarEnFragmento(nombreTabla, {
    id_paciente: payload.id_paciente,
    id_medico: payload.id_medico,
    id_sede: Number(payload.id_sede),
    fecha_hora: payload.fecha_hora,
    motivo: payload.motivo,
    estado
  });

  return {
    id_cita: idCita,
    fragmento: nombreTabla,
    estado,
    mensaje: `Cita asignada y guardada exitosamente en el fragmento horizontal [${nombreTabla}].`
  };
}

/**
 * Actualiza una cita (fecha_hora, motivo, estado, médico o paciente).
 *
 * 1. Localiza la cita y su fragmento con UNA sola consulta.
 * 2. Aplica las reglas de negocio (transiciones, registros cerrados, fechas).
 * 3. Verifica médico/paciente nuevos si se cambiaron.
 * 4. Modifica únicamente los campos que realmente cambian, en su fragmento.
 */
async function actualizarCita(idCita, payload) {
  const cita = await obtenerCitaPorId(idCita);

  const plan = reglas.planificarActualizacion(cita, payload);
  if (plan.error) {
    throw httpError(plan.error.status, plan.error.mensaje);
  }
  const { cambios } = plan;

  if (cambios.id_medico !== undefined) {
    await exigirMedicoDeLaSede(cambios.id_medico, cita.id_sede);
  }
  if (cambios.id_paciente !== undefined) {
    await exigirPaciente(cambios.id_paciente);
  }

  const camposCambiados = Object.keys(cambios);
  if (camposCambiados.length === 0) {
    return {
      ok: true,
      fragmento: cita.fragmento,
      estado: cita.estado,
      cambios: [],
      mensaje: `Cita ${idCita}: no había cambios que guardar.`
    };
  }

  const actualizada = await citaRepo.actualizarEnFragmento(cita.fragmento, idCita, cambios, cita);
  if (!actualizada) {
    const ubicacion = await citaRepo.localizarFragmento(idCita);
    if (!ubicacion) {
      throw httpError(404, `La cita ${idCita} dejó de existir antes de poder actualizarse.`);
    }
    throw httpError(409, 'La cita cambió mientras la editabas. Vuelve a abrirla y revisa los datos antes de guardar.');
  }

  return {
    ok: true,
    fragmento: cita.fragmento,
    estado: cambios.estado || cita.estado,
    cambios: camposCambiados,
    mensaje: `Cita ${idCita} actualizada en su fragmento [${cita.fragmento}].`
  };
}

/**
 * Elimina una cita de su fragmento correspondiente.
 * El fragmento se averigua con una sola consulta.
 */
async function eliminarCita(idCita) {
  const ubicacion = await citaRepo.localizarFragmento(idCita);
  if (!ubicacion) {
    throw httpError(404, `No se encontró la cita ${idCita} para eliminar.`);
  }

  const eliminada = await citaRepo.eliminarEnFragmento(ubicacion.fragmento, idCita);
  if (!eliminada) {
    throw httpError(404, `No se encontró la cita ${idCita} para eliminar.`);
  }

  return {
    ok: true,
    fragmento: ubicacion.fragmento,
    mensaje: `Cita ${idCita} eliminada exitosamente del fragmento [${ubicacion.fragmento}].`
  };
}

module.exports = {
  listarCitas,
  obtenerCitaPorId,
  registrarCita,
  actualizarCita,
  eliminarCita
};
