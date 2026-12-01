const { Router } = require('express');
const { wrapAsync } = require('../middlewares/error-handler');
const { requiere, exigirSede } = require('../middlewares/permisos');
const { httpError } = require('../middlewares/validators');
const { obtenerTodas } = require('../repositories/cita.repository');
const { fecha, idOpcional } = require('../services/parametros');

const router = Router();
router.get('/', requiere('agenda'), wrapAsync(async (req, res) => {
  const inicio = fecha(req.query.inicio, 'el inicio');
  const fin = fecha(req.query.fin, 'el fin');
  if (fin < inicio || Date.parse(fin) - Date.parse(inicio) > 41 * 86400000) {
    throw httpError(400, 'Selecciona un periodo de hasta 42 días.');
  }
  const estado = req.query.estado || undefined;
  if (estado && !['PROGRAMADA','ATENDIDA','CANCELADA'].includes(estado)) throw httpError(400, 'Selecciona un estado válido.');
  const idSede = idOpcional(req.query.sede, 'Sede');
  const idMedico = idOpcional(req.query.medico, 'Médico');
  const cuenta = req.cuentaClinica;
  if (idSede) exigirSede(cuenta, idSede);
  if (idMedico && cuenta.id_medico && idMedico !== cuenta.id_medico) throw httpError(403, 'Solo puedes consultar tu agenda.');
  const filas = await obtenerTodas({ inicio, fin, estado, idSede: cuenta.id_sede || idSede,
    idMedico: cuenta.id_medico || idMedico, idEspecialidad: idOpcional(req.query.especialidad,'Especialidad'),
    conAtencion: cuenta.rol === 'medico', limit: 1000 });
  res.json({ citas: filas, limite_alcanzado: filas.length === 1000 });
}));
module.exports = router;
