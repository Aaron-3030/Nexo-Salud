BEGIN;

LOCK TABLE public.medico IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.medico m LEFT JOIN public.especialidad e USING (id_especialidad)
    WHERE e.id_especialidad IS NULL OR lower(btrim(m.especialidad)) IS DISTINCT FROM lower(btrim(e.nombre))
  ) THEN
    RAISE EXCEPTION 'Hay profesionales con referencia inválida o texto divergente. Revise esas filas antes de migrar.';
  END IF;
END $$;

ALTER TABLE public.medico VALIDATE CONSTRAINT medico_id_especialidad_fkey;
-- RESTRICT detiene la migración si aparece una dependencia externa inesperada.
ALTER TABLE public.medico DROP COLUMN especialidad RESTRICT;

COMMIT;
