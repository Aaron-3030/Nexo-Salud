const servicio = require('../services/profesional.service');

async function listar(req, res) { res.json(await servicio.listar(req.query)); }
async function crear(req, res) { res.status(201).json(await servicio.guardar(null, req.body)); }
async function editar(req, res) { res.json(await servicio.guardar(req.params.id, req.body)); }
async function especialidades(req, res) {
  res.json(await servicio.especialidades({incluirInactivas:req.rolClinica==='administrador',
    idSede:req.cuentaClinica?.id_sede,idMedico:req.cuentaClinica?.id_medico}));
}
async function crearEspecialidad(req, res) { res.status(201).json(await servicio.guardarEspecialidad(null, req.body)); }
async function editarEspecialidad(req, res) { res.json(await servicio.guardarEspecialidad(req.params.id, req.body)); }
async function horarios(req, res) { res.json(await servicio.horarios(req.params.id)); }
async function guardarHorario(req, res) {
  res.status(req.params.horario ? 200 : 201).json(await servicio.guardarHorario(req.params.id, req.params.horario, req.body));
}
async function disponibilidad(req, res) { res.json(await servicio.disponibilidad(req.params.id, req.query.fecha, req.cuentaClinica)); }
async function citas(req, res) { res.json(await servicio.citasAsociadas(req.params.id)); }
module.exports = { listar, crear, editar, especialidades, crearEspecialidad, editarEspecialidad, horarios, guardarHorario, disponibilidad, citas };
