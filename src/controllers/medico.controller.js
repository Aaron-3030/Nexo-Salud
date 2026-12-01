// =====================================================================
// BD-CLINICA · Capa de Controladores (Controladores HTTP)
// Archivo: src/controllers/medico.controller.js
// Propósito: Manejo de peticiones HTTP para el recurso 'medico'
// =====================================================================

const medicoService = require('../services/medico.service');
const { httpError, validarSedeDeMedicos } = require('../middlewares/validators');
const { asegurarCatalogo } = require('../middlewares/sedes-cache');
const { exigirSede } = require('../middlewares/permisos');

/**
 * GET /api/medicos            -> todos los médicos
 * GET /api/medicos?sede=ID    -> solo los médicos de esa sede
 */
async function listarMedicos(req, res) {
  await asegurarCatalogo(); // catálogo de sedes para validar ?sede=
  const filtro = validarSedeDeMedicos(req.query);
  if (filtro) exigirSede(req.cuentaClinica, filtro);
  const idSede = req.cuentaClinica?.id_sede || filtro;
  const medicos = idSede !== undefined
    ? await medicoService.listarMedicosPorSede(idSede,req.cuentaClinica?.id_medico ?? undefined)
    : await medicoService.listarMedicos();
  res.status(200).json(medicos);
}

/**
 * GET /api/medicos/sede/:sedeId
 */
async function listarMedicosPorSede(req, res) {
  const idSede = req.params.sedeId;
  exigirSede(req.cuentaClinica, idSede);
  const medicos = await medicoService.listarMedicosPorSede(idSede,req.cuentaClinica?.id_medico ?? undefined);
  res.status(200).json(medicos);
}

/**
 * GET /api/medicos/detalle/:id
 */
async function obtenerMedicoPorId(req, res) {
  const idMedico = req.params.id;
  if (req.cuentaClinica?.id_medico && req.cuentaClinica.id_medico!==idMedico) {
    throw httpError(403, 'Tu cuenta solo puede consultar su propio perfil profesional.');
  }
  const medico = await medicoService.obtenerMedicoPorId(idMedico);
  exigirSede(req.cuentaClinica, medico.id_sede);
  res.status(200).json(medico);
}

module.exports = {
  listarMedicos,
  listarMedicosPorSede,
  obtenerMedicoPorId
};
