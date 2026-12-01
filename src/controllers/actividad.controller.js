const servicio = require('../services/actividad.service');

async function listar(req, res) { res.json(await servicio.listar(req.query)); }
async function obtener(req, res) { res.json(await servicio.obtener(req.params.id)); }
async function responsables(_req, res) { res.json(await servicio.responsables()); }
module.exports = { listar, obtener, responsables };
