const { Router } = require('express');
const { wrapAsync } = require('../middlewares/error-handler');
const { requiere } = require('../middlewares/permisos');
const servicio = require('../services/reporte.service');

const router = Router();
router.get('/resumen', requiere('resumen'), wrapAsync(async (req,res) => res.json(await servicio.resumen(req.cuentaClinica))));
router.get('/', requiere('reportes'), wrapAsync(async (req,res) => res.json(await servicio.generar(req.query))));
router.get('/csv', requiere('reportes'), wrapAsync(async (req,res) => {
  const data = await servicio.csv(req.query);
  res.attachment('nexo-salud-' + req.query.tipo + '.csv').type('text/csv').send(data);
}));
module.exports = router;
