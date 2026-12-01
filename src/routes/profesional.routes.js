const { Router } = require('express');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId, httpError } = require('../middlewares/validators');
const { requiere, permisosDe } = require('../middlewares/permisos');
const c = require('../controllers/profesional.controller');

const profesionales = Router();
const especialidades = Router();
const admin = requiere('profesionales');
const id = validarParamId('id', 'Profesional');

function permiteConsultar(req, _res, next) {
  if (permisosDe(req.rolClinica).some((p) => ['profesionales','agenda','reportes'].includes(p))) return next();
  return next(httpError(403, 'Tu cuenta no tiene permiso para consultar este catálogo.'));
}

function permiteDisponibilidad(req, _res, next) {
  if (permisosDe(req.rolClinica).some((p) => ['profesionales','agenda'].includes(p))) return next();
  return next(httpError(403, 'Tu cuenta no tiene permiso para consultar los horarios libres.'));
}

profesionales.get('/', admin, wrapAsync(c.listar));
profesionales.post('/', admin, wrapAsync(c.crear));
profesionales.put('/:id', admin, id, wrapAsync(c.editar));
profesionales.get('/:id/horarios', admin, id, wrapAsync(c.horarios));
profesionales.post('/:id/horarios', admin, id, wrapAsync(c.guardarHorario));
profesionales.put('/:id/horarios/:horario', admin, id, validarParamId('horario', 'Horario'), wrapAsync(c.guardarHorario));
profesionales.get('/:id/citas', admin, id, wrapAsync(c.citas));
profesionales.get('/:id/disponibilidad', permiteDisponibilidad, id, wrapAsync(c.disponibilidad));

especialidades.get('/', permiteConsultar, wrapAsync(c.especialidades));
especialidades.post('/', admin, wrapAsync(c.crearEspecialidad));
especialidades.put('/:id', admin, validarParamId('id', 'Especialidad'), wrapAsync(c.editarEspecialidad));

module.exports = { profesionales, especialidades };
