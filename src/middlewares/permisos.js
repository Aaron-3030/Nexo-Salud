const { httpError } = require('./validators');

const ROLES = Object.freeze({
  administrador: ['usuarios', 'profesionales', 'sedes', 'reportes', 'actividad', 'academico', 'demo:ejecutar', 'resumen'],
  recepcion: ['pacientes', 'pacientes:contacto', 'citas:leer', 'citas:motivo', 'citas:gestionar', 'agenda', 'resumen'],
  medico: ['citas:leer', 'citas:motivo', 'agenda', 'historial', 'resumen'],
  supervisor: ['reportes', 'actividad', 'academico', 'resumen']
});

function permisosDe(rol) {
  return Object.hasOwn(ROLES, rol) ? [...ROLES[rol], 'cuenta'] : [];
}

function autorizado(req,permiso) {
  return (req.permisosClinica ?? permisosDe(req.rolClinica)).includes(permiso);
}

function requiere(permiso) {
  return (req, _res, next) => {
    if (autorizado(req,permiso)) return next();
    return next(httpError(403, 'Tu cuenta no tiene permiso para realizar esta acción.'));
  };
}

function exigirSede(cuenta, idSede) {
  if (cuenta?.id_sede && Number(idSede) !== cuenta.id_sede) {
    throw httpError(403, 'Tu cuenta solo puede acceder a los registros de su sede.');
  }
}

function exigirCita(cuenta, cita) {
  exigirSede(cuenta, cita.id_sede);
  if (cuenta?.id_medico && cita.id_medico !== cuenta.id_medico) {
    throw httpError(403, 'Esta cita no está en tu agenda.');
  }
}

module.exports = { ROLES, permisosDe, autorizado, requiere, exigirSede, exigirCita };
