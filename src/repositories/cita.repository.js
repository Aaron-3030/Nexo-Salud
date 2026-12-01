// =====================================================================
// BD-CLINICA · Capa de Repositorios (Acceso a Datos)
// Archivo: src/repositories/cita.repository.js
// Propósito: Operaciones SQL sobre los fragmentos horizontales por sede:
//            - 'cita_ica' (Sede 1)
//            - 'cita_lima' (Sede 2)
//            - 'cita_arequipa' (Sede 3)
//
// Novedades de esta versión:
//   · Si se pide una sede, la consulta toca SOLO el fragmento de esa sede
//     (el motor no recorre las otras dos tablas).
//   · Las citas devuelven `sede_nombre`.
//   · Filtros opcionales por estado y límite de filas.
//   · Localización de una cita en UNA consulta (obtenerPorId / localizarFragmento).
//   · UPDATE dinámico: permite dejar un campo intacto (undefined) o
//     modificarlo; ya no depende de COALESCE.
//   · INSERT guarda el estado recibido (por defecto PROGRAMADA).
// =====================================================================

const { query } = require('../config/database');
const { construirAsignaciones, construirLimite } = require('./sql-util');

// ── Lista blanca de fragmentos horizontales (Seguridad contra inyección SQL) ──
const FRAGMENTOS = {
  1: 'cita_ica',
  2: 'cita_lima',
  3: 'cita_arequipa'
};

const TABLAS_VALIDAS = Object.values(FRAGMENTOS);

// Columnas que una actualización puede modificar.
// `id_sede` NO está: cambiar de sede implicaría mover la fila a otro fragmento.
const COLUMNAS_ACTUALIZABLES = ['fecha_hora', 'motivo', 'estado', 'id_medico', 'id_paciente'];

/**
 * Garantiza que el nombre de tabla provenga de la lista blanca.
 * Es una segunda barrera: aunque un servicio se equivocara, jamás se
 * concatenaría texto arbitrario dentro de una sentencia SQL.
 */
function asegurarTabla(nombreTabla) {
  if (!TABLAS_VALIDAS.includes(nombreTabla)) {
    throw new Error(`Fragmento no permitido: ${nombreTabla}`);
  }
  return nombreTabla;
}

/**
 * Construye la unión de los fragmentos indicados.
 * `filtro` es SQL fijo escrito en este archivo (por ejemplo "WHERE id_cita = $1"),
 * nunca texto del usuario.
 */
function unionDe(tablas, filtro = '') {
  return tablas
    .map(tabla => `SELECT '${tabla}' AS fragmento, id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM ${tabla} ${filtro}`)
    .join(' UNION ALL ');
}

// Columnas y uniones comunes de las consultas de lectura
const COLUMNAS_LECTURA = `
    c.fragmento,
    c.id_cita,
    c.id_sede,
    s.nombre AS sede_nombre,
    c.id_paciente,
    c.id_medico,
    p.nombres || ' ' || p.apellidos AS paciente,
    m.nombres || ' ' || m.apellidos AS medico,
    c.fecha_hora,
    c.motivo,
    c.estado`;

const UNIONES_LECTURA = `
    JOIN paciente_publico p ON p.id_paciente = c.id_paciente
    JOIN medico m ON m.id_medico = c.id_medico
    JOIN sede s ON s.id_sede = c.id_sede`;

/**
 * Obtiene el nombre seguro de la tabla correspondiente a la sede.
 */
function obtenerNombreTablaPorSede(idSede) {
  return FRAGMENTOS[Number(idSede)] || null;
}

/**
 * Lista citas con datos de paciente, médico y sede.
 *
 * @param {object}  [opciones]
 * @param {number}  [opciones.idSede]  Si se indica, consulta SOLO el fragmento de esa sede.
 * @param {string}  [opciones.estado]  Filtra por estado (PROGRAMADA, ATENDIDA, CANCELADA).
 * @param {number}  [opciones.limit]   Máximo de filas (1 a 1000). Si es inválido se ignora.
 * @param {object}  [opciones.antesDe]  Fecha e ID de la última cita de la página anterior.
 * @returns {Promise<Array>} Más recientes primero.
 *
 * Sin opciones devuelve la unión de los tres fragmentos (reconstrucción
 * horizontal completa), igual que la versión anterior.
 */
async function obtenerTodas({ idSede, idMedico, idEspecialidad, inicio, fin, estado, limit, antesDe, conAtencion = false } = {}) {
  let tablas = TABLAS_VALIDAS;
  if (idSede !== undefined && idSede !== null && idSede !== '') {
    const tabla = obtenerNombreTablaPorSede(idSede);
    if (!tabla) return []; // No existe un fragmento para esa sede
    tablas = [tabla];
  }

  const params = [];
  const condiciones = [];
  if (idMedico) {
    params.push(idMedico);
    condiciones.push(`c.id_medico = $${params.length}`);
  }
  if (idEspecialidad) {
    params.push(idEspecialidad);
    condiciones.push(`m.id_especialidad = $${params.length}`);
  }
  if (inicio) {
    params.push(inicio, fin);
    condiciones.push(`c.fecha_hora >= $${params.length - 1}::date AND c.fecha_hora < $${params.length}::date + 1`);
  }
  if (estado) {
    params.push(estado);
    condiciones.push(`c.estado = $${params.length}`);
  }
  if (antesDe) {
    params.push(antesDe.fechaHora, antesDe.idCita);
    condiciones.push(`(c.fecha_hora, c.id_cita) < ($${params.length - 1}, $${params.length})`);
  }
  const filtro = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const paginacion = construirLimite(params, limit);

  const sql = `
    SELECT ${COLUMNAS_LECTURA}${conAtencion ? ', a.id_atencion' : ''}
    FROM (${unionDe(tablas)}) c
    ${UNIONES_LECTURA}
    ${conAtencion ? 'LEFT JOIN atencion_medica a ON a.id_sede=c.id_sede AND a.id_cita=c.id_cita AND a.id_medico=c.id_medico' : ''}
    ${filtro}
    ORDER BY c.fecha_hora DESC, c.id_cita DESC
    ${paginacion}
  `;
  const { rows } = await query(sql, params);
  return rows;
}

/**
 * Busca UNA cita por su ID en cualquiera de los fragmentos, con una sola
 * consulta (antes se probaba fragmento por fragmento).
 * @returns {Promise<Object|null>} La cita con su `fragmento`, o null si no existe.
 */
async function obtenerPorId(idCita) {
  const sql = `
    SELECT ${COLUMNAS_LECTURA}
    FROM (${unionDe(TABLAS_VALIDAS, 'WHERE id_cita = $1')}) c
    ${UNIONES_LECTURA}
  `;
  const { rows } = await query(sql, [idCita]);
  return rows[0] || null;
}

/**
 * Devuelve en qué fragmento vive una cita (y su sede) sin traer el resto de datos.
 * @returns {Promise<{fragmento: string, id_sede: number}|null>}
 */
async function localizarFragmento(idCita) {
  const sql = TABLAS_VALIDAS
    .map(tabla => `SELECT '${tabla}' AS fragmento, id_sede FROM ${tabla} WHERE id_cita = $1`)
    .join(' UNION ALL ');
  const { rows } = await query(sql, [idCita]);
  return rows[0] || null;
}

/**
 * Cuenta las citas de un paciente en cada fragmento.
 * Sirve para explicar por qué no se puede eliminar a un paciente.
 * @returns {Promise<Array<{fragmento: string, id_sede: number, total: number}>>}
 *          Un elemento por fragmento (incluye los que tienen 0).
 */
async function contarPorPaciente(idPaciente) {
  const sql = Object.entries(FRAGMENTOS)
    .map(([idSede, tabla]) =>
      `SELECT '${tabla}' AS fragmento, ${Number(idSede)} AS id_sede, COUNT(*)::int AS total FROM ${tabla} WHERE id_paciente = $1`)
    .join(' UNION ALL ');
  const { rows } = await query(sql, [idPaciente]);
  return rows;
}

/**
 * Inserta una nueva cita en el fragmento horizontal correspondiente.
 * El nombre de la tabla proviene estrictamente de la lista blanca.
 * Si no se indica estado, la cita queda PROGRAMADA.
 */
async function insertarEnFragmento(nombreTabla, { id_paciente, id_medico, id_sede, fecha_hora, motivo, estado }) {
  asegurarTabla(nombreTabla);
  const sql = `
    INSERT INTO ${nombreTabla} (id_paciente, id_medico, id_sede, fecha_hora, motivo, estado)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id_cita
  `;
  const { rows } = await query(sql, [id_paciente, id_medico, id_sede, fecha_hora, motivo, estado || 'PROGRAMADA']);
  return rows[0].id_cita;
}

/**
 * Actualiza una cita en un fragmento específico.
 * Solo se modifican las columnas presentes en `campos` (valor !== undefined).
 * Si se proporciona la cita leída, PostgreSQL solo escribe si sus datos
 * editables coinciden todavía con los que se usaron para validar el cambio.
 * @returns {Promise<boolean>} true si la fila se actualizó o no requería cambios.
 */
async function actualizarEnFragmento(nombreTabla, idCita, campos = {}, citaLeida) {
  asegurarTabla(nombreTabla);
  const { asignaciones, valores } = construirAsignaciones(COLUMNAS_ACTUALIZABLES, campos);

  // Nada que modificar: solo se confirma que la cita existe en este fragmento
  if (asignaciones.length === 0) {
    const { rowCount } = await query(`SELECT 1 FROM ${nombreTabla} WHERE id_cita = $1`, [idCita]);
    return rowCount > 0;
  }

  valores.push(idCita);
  const condiciones = [`id_cita = $${valores.length}`];
  if (citaLeida) {
    for (const columna of COLUMNAS_ACTUALIZABLES) {
      valores.push(citaLeida[columna]);
      condiciones.push(`${columna} IS NOT DISTINCT FROM $${valores.length}`);
    }
  }
  const sql = `UPDATE ${nombreTabla} SET ${asignaciones.join(', ')} WHERE ${condiciones.join(' AND ')}`;
  const { rowCount } = await query(sql, valores);
  return rowCount > 0;
}

/**
 * Elimina una cita de un fragmento específico.
 */
async function eliminarEnFragmento(nombreTabla, idCita) {
  asegurarTabla(nombreTabla);
  const sql = `DELETE FROM ${nombreTabla} WHERE id_cita = $1`;
  const { rowCount } = await query(sql, [idCita]);
  return rowCount > 0;
}

module.exports = {
  FRAGMENTOS,
  obtenerNombreTablaPorSede,
  obtenerTodas,
  obtenerPorId,
  localizarFragmento,
  contarPorPaciente,
  insertarEnFragmento,
  actualizarEnFragmento,
  eliminarEnFragmento
};
