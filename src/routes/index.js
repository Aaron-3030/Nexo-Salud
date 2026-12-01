// =====================================================================
// BD-CLINICA · Capa de Enrutamiento Central
// Archivo: src/routes/index.js
// Propósito: Ensamblador de todas las rutas REST de la aplicación
// =====================================================================

const { Router } = require('express');
const sedeRoutes = require('./sede.routes');
const medicoRoutes = require('./medico.routes');
const pacienteRoutes = require('./paciente.routes');
const { consultaDniDisponible } = require('../controllers/paciente.controller');
const citaRoutes = require('./cita.routes');
const distribucionRoutes = require('./distribucion.routes');
const usuarioRoutes = require('./usuario.routes');
const historialRoutes = require('./historial.routes');
const actividadRoutes = require('./actividad.routes');
const agendaRoutes = require('./agenda.routes');
const reporteRoutes = require('./reporte.routes');
const { profesionales, especialidades } = require('./profesional.routes');
const { verificarEscritura } = require('../middlewares/control-acceso');
const { wrapAsync } = require('../middlewares/error-handler');
const { autorizado, permisosDe } = require('../middlewares/permisos');

const router = Router();

function rutasSesion(acceso) {
  const sesion = Router();
  sesion.post('/acceso/iniciar', verificarEscritura, wrapAsync(acceso.iniciar));
  sesion.post('/acceso/cerrar', verificarEscritura, wrapAsync(acceso.cerrar));
  return sesion;
}

router.get('/acceso', (req, res) => {
  res.json({
    rol: req.rolClinica,
    ...(req.cuentaClinica && {
      cuenta: req.cuentaClinica,
      permisos: permisosDe(req.rolClinica),
      demo_dni: consultaDniDisponible(req)
    }),
    demo_rollback: autorizado(req,'demo:ejecutar') && process.env.CLINICA_DEMO_ROLLBACK === 'true'
  });
});

// Mapeo de sub-recursos REST
router.use('/sedes', sedeRoutes);
router.use('/medicos', medicoRoutes);
router.use('/pacientes', pacienteRoutes);
router.use('/citas', citaRoutes);
router.use('/distribucion', distribucionRoutes);
router.use('/usuarios', usuarioRoutes);
router.use('/historial', historialRoutes);
router.use('/actividad', actividadRoutes);
router.use('/agenda', agendaRoutes);
router.use('/reportes', reporteRoutes);
router.use('/profesionales', profesionales);
router.use('/especialidades', especialidades);

module.exports = router;
module.exports.rutasSesion = rutasSesion;
