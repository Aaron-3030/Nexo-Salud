BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- El escenario de 50 000 filas utilizó este índice GIN para el filtro
-- por nombre con coincidencia parcial. Consulte docs/EXPLAIN_RESULTADOS.json.
CREATE INDEX IF NOT EXISTS idx_nexo_busqueda_paciente
    ON paciente_publico USING gin (lower(nombres || ' ' || apellidos) gin_trgm_ops);
COMMIT;
