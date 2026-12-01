// =====================================================================
// BD-CLINICA · Capa de Repositorios (Acceso a Datos)
// Archivo: src/repositories/sede.repository.js
// Propósito: Consultas SQL sobre la tabla catálogo 'sede'
// =====================================================================

const { query } = require('../config/database');

/**
 * Recupera todas las sedes ordenadas por su identificador.
 * @returns {Promise<Array<{id_sede: number, nombre: string, region: string}>>}
 */
async function obtenerTodas() {
  const sql = 'SELECT id_sede, nombre, region FROM sede ORDER BY id_sede ASC';
  const { rows } = await query(sql);
  return rows;
}

/**
 * Busca una sede específica por su identificador.
 * @param {number} idSede
 * @returns {Promise<Object|null>}
 */
async function obtenerPorId(idSede) {
  const sql = 'SELECT id_sede, nombre, region FROM sede WHERE id_sede = $1';
  const { rows } = await query(sql, [idSede]);
  return rows[0] || null;
}

async function actualizar(id, nombre, region) {
  const { rows } = await query('UPDATE sede SET nombre=$2,region=$3 WHERE id_sede=$1 RETURNING id_sede,nombre,region', [id,nombre,region]);
  return rows[0];
}

module.exports = {
  obtenerTodas,
  obtenerPorId,
  actualizar
};
