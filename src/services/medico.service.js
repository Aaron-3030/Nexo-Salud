// =====================================================================
// BD-CLINICA · Capa de Servicios (Lógica de Negocio)
// Archivo: src/services/medico.service.js
// Propósito: Reglas de negocio y consulta de profesionales médicos
// =====================================================================

const medicoRepo = require('../repositories/medico.repository');
const sedeRepo = require('../repositories/sede.repository');
const { httpError } = require('../middlewares/validators');

/**
 * Obtiene todos los médicos del sistema.
 */
async function listarMedicos() {
  return await medicoRepo.obtenerTodos();
}

/**
 * Obtiene los médicos asignados a una sede específica, validando la existencia de la sede.
 */
async function listarMedicosPorSede(idSede,idMedico) {
  // Validar si la sede existe
  const sede = await sedeRepo.obtenerPorId(idSede);
  if (!sede) {
    throw httpError(404, `La sede ${idSede} no existe en el sistema.`);
  }
  return await medicoRepo.obtenerPorSede(idSede,idMedico);
}

/**
 * Obtiene los detalles de un médico por su identificador.
 */
async function obtenerMedicoPorId(idMedico) {
  const medico = await medicoRepo.obtenerPorId(idMedico);
  if (!medico) {
    throw httpError(404, `No se encontró el médico con ID ${idMedico}.`);
  }
  return medico;
}

module.exports = {
  listarMedicos,
  listarMedicosPorSede,
  obtenerMedicoPorId
};
