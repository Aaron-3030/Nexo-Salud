-- =====================================================================
-- Script 06: OPTIMIZACIONES E ÍNDICES ADICIONALES (NO DESTRUCTIVO)
-- Requiere haber ejecutado los scripts 01 a 03.
-- Este script agrega índices recomendados según las mejores prácticas de
-- PostgreSQL para acelerar consultas frecuentes de ordenamiento, filtrado
-- y soporte a claves foráneas sin alterar los datos existentes ni los
-- esquemas de fragmentación.
-- =====================================================================

-- 1. Índice para acelerar la búsqueda y ordenamiento de pacientes por apellido y nombre
CREATE INDEX IF NOT EXISTS idx_paciente_publico_apellidos_nombres
    ON paciente_publico (apellidos, nombres);

-- 2. Índice para la clave foránea id_sede_registro en paciente_publico
--    Evita escaneos secuenciales al filtrar por sede de registro
CREATE INDEX IF NOT EXISTS idx_paciente_publico_sede
    ON paciente_publico (id_sede_registro);

-- 3. Índices en fecha_hora DESC para optimizar la consulta global de citas
--    La vista y el endpoint /api/citas ordenan por fecha_hora DESC
CREATE INDEX IF NOT EXISTS idx_cita_ica_fecha_hora
    ON cita_ica (fecha_hora DESC);

CREATE INDEX IF NOT EXISTS idx_cita_lima_fecha_hora
    ON cita_lima (fecha_hora DESC);

CREATE INDEX IF NOT EXISTS idx_cita_arequipa_fecha_hora
    ON cita_arequipa (fecha_hora DESC);

-- 4. Índices para clave foránea id_medico en los fragmentos de citas
--    Mejoran el rendimiento en los JOINs con la tabla medico y el filtrado por médico
CREATE INDEX IF NOT EXISTS idx_cita_ica_medico
    ON cita_ica (id_medico);

CREATE INDEX IF NOT EXISTS idx_cita_lima_medico
    ON cita_lima (id_medico);

CREATE INDEX IF NOT EXISTS idx_cita_arequipa_medico
    ON cita_arequipa (id_medico);

-- 5. Índices para filtrado por estado de cita
CREATE INDEX IF NOT EXISTS idx_cita_ica_estado
    ON cita_ica (estado);

CREATE INDEX IF NOT EXISTS idx_cita_lima_estado
    ON cita_lima (estado);

CREATE INDEX IF NOT EXISTS idx_cita_arequipa_estado
    ON cita_arequipa (estado);

-- =====================================================================
-- Consultas de verificación del impacto de los índices
-- =====================================================================
-- Comprobar índices creados:
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('paciente_publico', 'paciente_sensible', 'cita_ica', 'cita_lima', 'cita_arequipa')
ORDER BY tablename, indexname;
