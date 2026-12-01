// =====================================================================
// BD-CLINICA · Capa de Repositorios (Acceso a Datos)
// Archivo: src/repositories/paciente.repository.js
// Propósito: Operaciones SQL directas sobre los fragmentos verticales:
//            - 'paciente_publico' (datos generales)
//            - 'paciente_sensible' (datos confidenciales y de salud)
//
// Novedades de esta versión:
//   · Las lecturas devuelven `sede_nombre` (sede de registro).
//   · UPDATE dinámico: undefined = no tocar, null = borrar el valor,
//     otro valor = modificar. Ya no se usa COALESCE, que impedía borrar
//     teléfono, correo, dirección, grupo sanguíneo o alergias.
//   · `existe()` permite verificar y bloquear la fila dentro de una transacción.
//   · `obtenerPublicoPorId()` lee solo el fragmento público.
// =====================================================================

const { query } = require('../config/database');
const { construirAsignaciones, construirLimite } = require('./sql-util');

// Listas blancas de columnas actualizables en cada fragmento vertical
const COLUMNAS_PUBLICAS = ['nombres', 'apellidos', 'fecha_nacimiento', 'sexo', 'id_sede_registro'];
const COLUMNAS_SENSIBLES = ['dni', 'telefono', 'correo', 'direccion', 'grupo_sanguineo', 'alergias'];

/**
 * Consulta únicamente el fragmento público de pacientes.
 * Demuestra el aislamiento de datos sensibles para recepción/triaje.
 */
function filtrarPacientes(params, { q, despuesDe, idSede }, incluirDni) {
  const condiciones = [];
  if (q) {
    params.push(`%${q.replace(/[!%_]/g, '!$&')}%`);
    const patron = `LOWER($${params.length}) ESCAPE '!'`;
    const dni = incluirDni ? ` OR s.dni LIKE ${patron}` : '';
    condiciones.push(`(LOWER(p.nombres || ' ' || p.apellidos) LIKE ${patron}${dni})`);
  }
  if (despuesDe) {
    params.push(despuesDe);
    condiciones.push(`p.id_paciente > $${params.length}`);
  }
  if (idSede) {
    params.push(idSede);
    condiciones.push(`p.id_sede_registro = $${params.length}`);
  }
  return condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
}

async function obtenerSoloPublicos(filtros = {}) {
  const params = [];
  const filtro = filtrarPacientes(params, filtros, false);
  const paginacion = construirLimite(params, filtros.limit);
  const sql = `
    SELECT p.id_paciente, p.nombres, p.apellidos, p.fecha_nacimiento, p.sexo,
           p.id_sede_registro, sd.nombre AS sede_nombre
    FROM paciente_publico p
    JOIN sede sd ON sd.id_sede = p.id_sede_registro
    ${filtro}
    ORDER BY p.id_paciente ASC
    ${paginacion}
  `;
  const { rows } = await query(sql, params);
  return rows;
}

/**
 * Obtiene un paciente leyendo SOLO el fragmento público (sin datos sensibles).
 */
async function obtenerPublicoPorId(idPaciente) {
  const sql = `
    SELECT p.id_paciente, p.nombres, p.apellidos, p.fecha_nacimiento, p.sexo,
           p.id_sede_registro, sd.nombre AS sede_nombre
    FROM paciente_publico p
    JOIN sede sd ON sd.id_sede = p.id_sede_registro
    WHERE p.id_paciente = $1
  `;
  const { rows } = await query(sql, [idPaciente]);
  return rows[0] || null;
}

/**
 * Reconstruye la entidad completa del paciente mediante un JOIN
 * entre ambos fragmentos verticales a través de la PK compartida 'id_paciente'.
 * (Demostración de reconstrucción vertical requerida por la rúbrica).
 */
async function obtenerReconstruidos(filtros = {}) {
  const params = [];
  const filtro = filtrarPacientes(params, filtros, true);
  const paginacion = construirLimite(params, filtros.limit);
  const sql = `
    SELECT p.id_paciente, p.nombres, p.apellidos, p.fecha_nacimiento, p.sexo,
           p.id_sede_registro, sd.nombre AS sede_nombre,
           s.dni, s.telefono, s.correo, s.direccion, s.grupo_sanguineo, s.alergias
    FROM paciente_publico p
    JOIN paciente_sensible s ON s.id_paciente = p.id_paciente
    JOIN sede sd ON sd.id_sede = p.id_sede_registro
    ${filtro}
    ORDER BY p.id_paciente ASC
    ${paginacion}
  `;
  const { rows } = await query(sql, params);
  return rows;
}

/**
 * Obtiene un paciente específico reconstruido por su ID.
 */
async function obtenerPorId(idPaciente) {
  const sql = `
    SELECT p.id_paciente, p.nombres, p.apellidos, p.fecha_nacimiento, p.sexo,
           p.id_sede_registro, sd.nombre AS sede_nombre,
           s.dni, s.telefono, s.correo, s.direccion, s.grupo_sanguineo, s.alergias
    FROM paciente_publico p
    JOIN paciente_sensible s ON s.id_paciente = p.id_paciente
    JOIN sede sd ON sd.id_sede = p.id_sede_registro
    WHERE p.id_paciente = $1
  `;
  const { rows } = await query(sql, [idPaciente]);
  return rows[0] || null;
}

/**
 * Verifica que el paciente exista. Pensado para usarse DENTRO de una transacción:
 * con { bloquear: true } la fila queda bloqueada (FOR UPDATE) hasta el COMMIT/ROLLBACK,
 * de modo que otra petición no pueda modificarla o borrarla en medio de la operación.
 *
 * @param {object}  client   Cliente de la transacción (o un objeto con método query).
 * @param {number}  idPaciente
 * @param {object}  [opciones]
 * @param {boolean} [opciones.bloquear=false]
 * @returns {Promise<boolean>}
 */
async function existe(client, idPaciente, { bloquear = false } = {}) {
  const sql = `SELECT 1 FROM paciente_publico WHERE id_paciente = $1${bloquear ? ' FOR UPDATE' : ''}`;
  const { rowCount } = await client.query(sql, [idPaciente]);
  return rowCount > 0;
}

/**
 * Inserta en el fragmento 'paciente_publico' usando el cliente de transacción.
 * Devuelve el 'id_paciente' generado por la secuencia compartida.
 */
async function insertarPublico(client, { nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro }) {
  const sql = `
    INSERT INTO paciente_publico (nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id_paciente
  `;
  const { rows } = await client.query(sql, [nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro]);
  return rows[0].id_paciente;
}

/**
 * Inserta en el fragmento 'paciente_sensible' usando el cliente de transacción
 * y el ID generado por el fragmento público.
 */
async function insertarSensible(client, idPaciente, { dni, telefono, correo, direccion, grupo_sanguineo, alergias }) {
  const sql = `
    INSERT INTO paciente_sensible (id_paciente, dni, telefono, correo, direccion, grupo_sanguineo, alergias)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `;
  await client.query(sql, [idPaciente, dni, telefono, correo, direccion, grupo_sanguineo, alergias]);
}

/**
 * Ejecuta un UPDATE dinámico sobre un fragmento vertical.
 * Si no hay columnas que modificar, solo comprueba que la fila exista
 * (devuelve 1 si existe, 0 si no), igual que un UPDATE normal.
 */
async function actualizarFragmento(client, tabla, columnas, idPaciente, datos) {
  const { asignaciones, valores } = construirAsignaciones(columnas, datos);

  if (asignaciones.length === 0) {
    const { rowCount } = await client.query(`SELECT 1 FROM ${tabla} WHERE id_paciente = $1`, [idPaciente]);
    return rowCount;
  }

  valores.push(idPaciente);
  const sql = `UPDATE ${tabla} SET ${asignaciones.join(', ')} WHERE id_paciente = $${valores.length}`;
  const { rowCount } = await client.query(sql, valores);
  return rowCount;
}

/**
 * Actualiza los datos generales en el fragmento público.
 * @returns {Promise<number>} Filas afectadas (o existentes, si no había cambios).
 */
async function actualizarPublico(client, idPaciente, datos = {}) {
  return actualizarFragmento(client, 'paciente_publico', COLUMNAS_PUBLICAS, idPaciente, datos);
}

/**
 * Actualiza los datos médicos y de contacto en el fragmento sensible.
 * Pasar null en teléfono, correo, dirección, grupo_sanguineo o alergias
 * borra el valor guardado; pasar undefined lo deja intacto.
 * @returns {Promise<number>} Filas afectadas (o existentes, si no había cambios).
 */
async function actualizarSensible(client, idPaciente, datos = {}) {
  return actualizarFragmento(client, 'paciente_sensible', COLUMNAS_SENSIBLES, idPaciente, datos);
}

/**
 * Elimina un paciente de 'paciente_publico'.
 * Por la restricción de clave foránea con 'ON DELETE CASCADE' definida en SQL,
 * PostgreSQL elimina en cascada de forma atómica su registro correspondiente en 'paciente_sensible'.
 * Si el paciente tiene citas en cualquier fragmento horizontal, PostgreSQL lo rechaza (23503).
 *
 * @param {number} idPaciente
 * @param {object} [client] Cliente de transacción opcional; sin él se usa el pool.
 */
async function eliminar(idPaciente, client = null) {
  const ejecutor = client || { query };
  const { rowCount } = await ejecutor.query('DELETE FROM paciente_publico WHERE id_paciente = $1', [idPaciente]);
  return rowCount > 0;
}

module.exports = {
  obtenerSoloPublicos,
  obtenerPublicoPorId,
  obtenerReconstruidos,
  obtenerPorId,
  existe,
  insertarPublico,
  insertarSensible,
  actualizarPublico,
  actualizarSensible,
  eliminar
};
