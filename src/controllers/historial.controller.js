const servicio = require('../services/historial.service');

async function pacientes(req, res) { res.json(await servicio.pacientes(req.cuentaClinica, req.query.q)); }
async function listar(req, res) { res.json(await servicio.listar(req.cuentaClinica, req.query)); }
async function obtener(req, res) { res.json(await servicio.obtener(req.cuentaClinica, req.params.id)); }
async function registrar(req, res) { res.status(201).json(await servicio.registrar(req.cuentaClinica, req.body)); }
async function corregir(req, res) { res.json(await servicio.corregir(req.cuentaClinica, req.params.id, req.body)); }
module.exports = { pacientes, listar, obtener, registrar, corregir };
