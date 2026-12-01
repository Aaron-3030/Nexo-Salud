// =====================================================================
// BD-CLINICA · Capa de Enrutamiento
// Archivo: src/routes/sede.routes.js
// =====================================================================

const { Router } = require('express');
const sedeController = require('../controllers/sede.controller');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId } = require('../middlewares/validators');
const { httpError } = require('../middlewares/validators');
const { requiere } = require('../middlewares/permisos');
const { invalidarSedes } = require('../middlewares/sedes-cache');
const { actualizar } = require('../repositories/sede.repository');
const { texto } = require('../services/parametros');

const router = Router();

router.get('/', wrapAsync(sedeController.listarSedes));
router.get('/:id', validarParamId('id', 'ID de sede'), wrapAsync(sedeController.obtenerSedePorId));
router.put('/:id', requiere('sedes'), validarParamId('id', 'Sede'), wrapAsync(async (req,res) => {
  const sede = await actualizar(req.params.id, texto(req.body?.nombre, 'El nombre', 60, true),
    texto(req.body?.region, 'La región', 40, true));
  if (!sede) throw httpError(404, 'No se encontró la sede.');
  invalidarSedes();
  res.json(sede);
}));

module.exports = router;
