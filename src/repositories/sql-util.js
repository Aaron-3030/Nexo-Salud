// =====================================================================
// BD-CLINICA · Capa de Repositorios (Acceso a Datos)
// Archivo: src/repositories/sql-util.js
// Propósito: Utilidades compartidas para construir sentencias SQL
//            dinámicas de forma segura.
//
// Regla de seguridad: los NOMBRES de columna y de tabla nunca provienen
// del usuario. Siempre se toman de listas blancas escritas en el código;
// los VALORES siempre viajan como parámetros ($1, $2...) del driver.
// =====================================================================

/**
 * Arma las asignaciones de un UPDATE a partir de una lista blanca de columnas.
 *
 * Semántica de cada valor en `datos`:
 *   · undefined -> la columna NO se toca (campo ausente en la petición)
 *   · null      -> la columna se pone en NULL (el usuario borró el dato)
 *   · otro      -> la columna recibe el nuevo valor
 *
 * Esto reemplaza al antiguo patrón COALESCE($n, columna), que no permitía
 * borrar valores opcionales (teléfono, alergias, etc.).
 *
 * @param {string[]} columnasPermitidas Lista blanca de columnas actualizables.
 * @param {object}   datos              Valores recibidos.
 * @returns {{ asignaciones: string[], valores: any[] }}
 *          asignaciones: ["columna = $1", ...]   valores: [v1, ...]
 */
function construirAsignaciones(columnasPermitidas, datos = {}) {
  const asignaciones = [];
  const valores = [];

  for (const columna of columnasPermitidas) {
    if (datos[columna] !== undefined) {
      valores.push(datos[columna]);
      asignaciones.push(`${columna} = $${valores.length}`);
    }
  }

  return { asignaciones, valores };
}

/**
 * Convierte un valor de paginación en un entero positivo seguro
 * o devuelve null si no es utilizable (para ignorarlo).
 */
function limiteSeguro(valor, maximo) {
  const n = typeof valor === 'string' && /^\d{1,6}$/.test(valor.trim()) ? Number(valor.trim()) : valor;
  if (!Number.isInteger(n) || n <= 0) return null;
  return Math.min(n, maximo);
}

function construirLimite(params, limit) {
  const tope = limiteSeguro(limit, 1000);
  if (!tope) return '';
  params.push(tope);
  return `LIMIT $${params.length}`;
}

module.exports = { construirAsignaciones, limiteSeguro, construirLimite };
