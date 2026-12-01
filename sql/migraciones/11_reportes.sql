BEGIN;
-- Los datos anteriores a esta migración no tienen fecha de alta conocida.
ALTER TABLE paciente_publico ADD COLUMN creado_en TIMESTAMPTZ;
ALTER TABLE paciente_publico ALTER COLUMN creado_en SET DEFAULT now();
CREATE INDEX idx_paciente_publico_creado ON paciente_publico(creado_en) WHERE creado_en IS NOT NULL;
COMMIT;
