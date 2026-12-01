const servicio = require('../services/usuario.service');
const { httpError } = require('../middlewares/validators');

async function listar(req, res) {
  res.json(await servicio.listar(req.query));
}

async function crear(req, res) {
  res.status(201).json(await servicio.crear(req.body));
}

async function editar(req, res) {
  res.json(await servicio.editar(req.params.id, req.body, req.cuentaClinica));
}

async function cambiarPropia(req, res) {
  if (!req.cuentaClinica) throw httpError(403, 'Esta cuenta se administra mediante la configuración local.');
  await servicio.cambiarClavePropia(req.cuentaClinica, req.body);
  res.json({ ok: true });
}

async function restablecer(req, res) {
  if (req.params.id === req.cuentaClinica.id_usuario) throw httpError(400, 'Usa Cambiar mi contraseña en tu cuenta.');
  await servicio.restablecerClave(req.params.id, req.body);
  res.json({ ok: true });
}

module.exports = { listar, crear, editar, cambiarPropia, restablecer };
