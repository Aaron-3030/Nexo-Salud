// =====================================================================
// BD-CLINICA · Capa de Servicios (Lógica de Negocio)
// Archivo: src/services/distribucion.service.js
// Propósito: Análisis y consolidación de métricas de fragmentación de datos
// =====================================================================

const { randomInt } = require('node:crypto');
const { tx } = require('../config/database');
const { httpError } = require('../middlewares/validators');
const distRepo = require('../repositories/distribucion.repository');
const pacienteRepo = require('../repositories/paciente.repository');
const sedeRepo = require('../repositories/sede.repository');

/**
 * Obtiene el conteo exacto de filas en cada fragmento y genera estadísticas analíticas.
 *
 * `paridad_vertical_exacta` compara IDENTIFICADORES entre los dos fragmentos
 * verticales (no solo cantidades): es true únicamente si no hay pacientes
 * públicos sin su registro sensible ni sensibles sin su registro público.
 */
async function obtenerResumenDistribucion() {
  const [filasPorTabla, paridad] = await Promise.all([
    distRepo.obtenerEstadisticasFragmentos(),
    distRepo.obtenerParidadVertical()
  ]);

  // Mapeo rápido a objeto para cálculos
  const conteo = {};
  for (const fila of filasPorTabla) {
    conteo[fila.tabla] = fila.filas;
  }

  const totalCitas = (conteo.cita_ica || 0) + (conteo.cita_lima || 0) + (conteo.cita_arequipa || 0);
  const totalPacientesPublicos = conteo.paciente_publico || 0;
  const porcentaje = (filas) => (totalCitas > 0 ? Number((((filas || 0) / totalCitas) * 100).toFixed(1)) : 0);

  return {
    raw: filasPorTabla,
    totales: {
      pacientes: totalPacientesPublicos,
      citas: totalCitas,
      paridad_vertical_exacta: paridad.paridad_exacta,
      publicos_sin_sensible: paridad.publicos_sin_sensible,
      sensibles_sin_publico: paridad.sensibles_sin_publico
    },
    citas_por_sede: {
      ica: { filas: conteo.cita_ica || 0, porcentaje: porcentaje(conteo.cita_ica) },
      lima: { filas: conteo.cita_lima || 0, porcentaje: porcentaje(conteo.cita_lima) },
      arequipa: { filas: conteo.cita_arequipa || 0, porcentaje: porcentaje(conteo.cita_arequipa) }
    }
  };
}

/**
 * Verificación integral (solo lectura) de la fragmentación con los datos ACTUALES:
 * completitud y disyunción horizontal, y reconstrucción vertical por ids.
 */
async function obtenerVerificacionEnVivo() {
  return await distRepo.verificarFragmentacionEnVivo();
}

async function simularRollback() {
  const [sede] = await sedeRepo.obtenerTodas();
  if (!sede) throw httpError(409, 'La demostración necesita al menos una sede de prueba.');

  const paciente = {
    nombres: 'Paciente', apellidos: 'De Demostración',
    fecha_nacimiento: '2000-01-01', sexo: 'F', id_sede_registro: sede.id_sede
  };

  for (let intento = 0; intento < 4; intento += 1) {
    const dni = String(randomInt(10000000, 100000000));
    const sensibles = { dni, telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null };
    const ids = [];
    try {
      await tx(async (client) => {
        for (let copia = 0; copia < 2; copia += 1) {
          const id = await pacienteRepo.insertarPublico(client, paciente);
          ids.push(id);
          await pacienteRepo.insertarSensible(client, id, sensibles);
        }
        // También se revierte si el esquema perdió la restricción de unicidad.
        throw httpError(409, 'La base de pruebas aceptó un DNI duplicado. Revisa la restricción de unicidad.');
      });
    } catch (error) {
      if (error.code !== '23505' || error.constraint !== 'uq_paciente_sensible_dni') throw error;
      // Puede que el DNI aleatorio ya exista. Vuelve a intentar con otro.
      if (ids.length === 1) continue;
      const filas = await Promise.all(ids.map((id) => pacienteRepo.obtenerPublicoPorId(id)));
      if (filas.some(Boolean)) throw httpError(500, 'La demostración encontró registros de prueba después de revertir la transacción.');
      return { revertida: true, codigo_pg: error.code, registros_restantes: 0 };
    }
  }
  throw httpError(409, 'No se pudo generar un DNI de prueba disponible. Intenta ejecutar la demostración de nuevo.');
}

module.exports = {
  obtenerResumenDistribucion,
  obtenerVerificacionEnVivo,
  simularRollback
};
