BEGIN;

CREATE FUNCTION public.nexo_especialidad_programada() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.id_especialidad_programada := NULL;
  ELSE
    NEW.id_especialidad_programada := OLD.id_especialidad_programada;
    IF (NEW.id_medico, NEW.fecha_hora, NEW.estado) IS NOT DISTINCT FROM (OLD.id_medico, OLD.fecha_hora, OLD.estado) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.estado = 'PROGRAMADA' THEN
    SELECT id_especialidad INTO NEW.id_especialidad_programada FROM public.medico
    WHERE id_medico=NEW.id_medico AND id_sede=NEW.id_sede FOR SHARE;
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE fragmento text;
BEGIN
  FOREACH fragmento IN ARRAY ARRAY['cita_ica','cita_lima','cita_arequipa'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN id_especialidad_programada integer REFERENCES public.especialidad(id_especialidad)',fragmento);
    EXECUTE format('CREATE TRIGGER nexo_preparar_especialidad BEFORE INSERT OR UPDATE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.nexo_especialidad_programada()',fragmento);
  END LOOP;
END $$;

ALTER TABLE public.atencion_medica ADD COLUMN id_especialidad_atencion integer REFERENCES public.especialidad(id_especialidad);

CREATE FUNCTION public.nexo_especialidad_atendida() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT id_especialidad INTO NEW.id_especialidad_atencion FROM public.medico
    WHERE id_medico=NEW.id_medico AND id_sede=NEW.id_sede FOR SHARE;
  ELSE
    NEW.id_especialidad_atencion := OLD.id_especialidad_atencion;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER nexo_conservar_especialidad BEFORE INSERT OR UPDATE OF id_especialidad_atencion ON public.atencion_medica
FOR EACH ROW EXECUTE FUNCTION public.nexo_especialidad_atendida();

CREATE OR REPLACE VIEW public.v_cita AS
SELECT id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado,id_especialidad_programada FROM public.cita_ica
UNION ALL
SELECT id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado,id_especialidad_programada FROM public.cita_lima
UNION ALL
SELECT id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado,id_especialidad_programada FROM public.cita_arequipa;

COMMIT;
