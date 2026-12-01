// =====================================================================
// BD-CLINICA · Capa de Controladores (Controladores HTTP)
// Archivo: src/controllers/cita.controller.js
// Propósito: Manejo de peticiones HTTP para el recurso 'cita' (fragmentos horizontales)
// =====================================================================

const citaService = require('../services/cita.service');
const { httpError, validarCitaPayload, validarFiltrosCitas } = require('../middlewares/validators');
const { asegurarCatalogo } = require('../middlewares/sedes-cache');
const { autorizado, exigirSede, exigirCita } = require('../middlewares/permisos');
const { obtenerPublicoPorId } = require('../repositories/paciente.repository');

function citaParaRol(cita, req) {
  return autorizado(req,'citas:motivo') ? cita : { ...cita, motivo: null };
}

async function verificarPaciente(id, cuenta) {
  if (!cuenta || id === undefined) return;
  const paciente = await obtenerPublicoPorId(id);
  if (!paciente) throw httpError(404, 'No se encontró al paciente.');
  exigirSede(cuenta, paciente.id_sede_registro);
}

/**
 * GET /api/citas?id_sede=&estado=&limit=
 * Los tres filtros son opcionales. Con id_sede la consulta se dirige SOLO al
 * fragmento horizontal de esa sede (el filtro ya no se hace en memoria).
 */
async function listarCitas(req, res) {
  await asegurarCatalogo(); // catálogo de sedes para validar id_sede
  const filtros = validarFiltrosCitas(req.query);
  const cuenta = req.cuentaClinica;
  if (cuenta?.id_sede) {
    if (filtros.idSede) exigirSede(cuenta, filtros.idSede);
    filtros.idSede = cuenta.id_sede;
    filtros.idMedico = cuenta.id_medico;
  }
  const citas = await citaService.listarCitas(filtros);
  res.status(200).json(citas.map((cita) => citaParaRol(cita, req)));
}

/**
 * GET /api/citas/:id
 * Devuelve una cita con su fragmento, paciente, médico y sede.
 */
async function obtenerCitaPorId(req, res) {
  const cita = await citaService.obtenerCitaPorId(req.params.id);
  exigirCita(req.cuentaClinica, cita);
  res.status(200).json(citaParaRol(cita, req));
}

/**
 * POST /api/citas
 */
async function crearCita(req, res) {
  const payloadSanitizado = validarCitaPayload(req.body, false);
  exigirSede(req.cuentaClinica, payloadSanitizado.id_sede);
  await verificarPaciente(payloadSanitizado.id_paciente, req.cuentaClinica);
  if (req.cuentaClinica && payloadSanitizado.estado === 'ATENDIDA') {
    throw httpError(403, 'El médico debe cerrar la cita al registrar la atención.');
  }
  const resultado = await citaService.registrarCita(payloadSanitizado);
  res.status(201).json(resultado);
}

/**
 * PUT /api/citas/:id
 */
async function actualizarCita(req, res) {
  const id = req.params.id;
  const payloadSanitizado = validarCitaPayload(req.body, true);
  if (req.cuentaClinica) {
    exigirCita(req.cuentaClinica, await citaService.obtenerCitaPorId(id));
    await verificarPaciente(payloadSanitizado.id_paciente, req.cuentaClinica);
    if (payloadSanitizado.estado === 'ATENDIDA') throw httpError(403, 'El médico debe cerrar la cita al registrar la atención.');
  }
  const resultado = await citaService.actualizarCita(id, payloadSanitizado);
  res.status(200).json(resultado);
}

/**
 * DELETE /api/citas/:id
 */
async function eliminarCita(req, res) {
  const id = req.params.id;
  const resultado = await citaService.eliminarCita(id);
  res.status(200).json(resultado);
}

module.exports = {
  listarCitas,
  obtenerCitaPorId,
  crearCita,
  actualizarCita,
  eliminarCita
};
