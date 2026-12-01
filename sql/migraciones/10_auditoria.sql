BEGIN;

CREATE TABLE nexo_auditoria (
    id_evento BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
    id_usuario INTEGER REFERENCES nexo_usuario(id_usuario),
    operacion VARCHAR(6) NOT NULL CHECK (operacion IN ('INSERT','UPDATE','DELETE')),
    entidad VARCHAR(30) NOT NULL,
    id_registro INTEGER NOT NULL,
    id_sede SMALLINT REFERENCES sede(id_sede),
    campos TEXT[] NOT NULL DEFAULT '{}',
    accion VARCHAR(30) NOT NULL
);
CREATE INDEX idx_auditoria_fecha ON nexo_auditoria(fecha DESC,id_evento DESC);
CREATE INDEX idx_auditoria_usuario ON nexo_auditoria(id_usuario,id_evento DESC);
CREATE INDEX idx_auditoria_sede ON nexo_auditoria(id_sede,id_evento DESC);
REVOKE ALL ON nexo_auditoria FROM PUBLIC;

CREATE FUNCTION nexo_auditar_registro() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    anterior JSONB;
    actual JSONB;
    fila JSONB;
    permitidos TEXT[] := string_to_array(TG_ARGV[2],',');
    cambios TEXT[] := '{}';
    etiqueta TEXT := lower(TG_OP);
    sede SMALLINT;
    actor INTEGER := nullif(current_setting('nexo.actor', true),'')::int;
BEGIN
    IF TG_OP <> 'INSERT' THEN anterior := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN actual := to_jsonb(NEW); END IF;
    fila := coalesce(actual,anterior);
    sede := coalesce(nullif(fila->>'id_sede',''),nullif(fila->>'id_sede_registro',''))::smallint;
    IF sede IS NULL AND TG_ARGV[0]='paciente' AND TG_TABLE_NAME='paciente_sensible' THEN
      SELECT id_sede_registro INTO sede FROM public.paciente_publico WHERE id_paciente=(fila->>'id_paciente')::int;
    END IF;

    IF TG_OP='UPDATE' THEN
      SELECT coalesce(array_agg(campo ORDER BY campo),'{}') INTO cambios
      FROM unnest(permitidos) AS campo WHERE anterior->campo IS DISTINCT FROM actual->campo;
      IF TG_ARGV[0]='usuario' AND anterior->'clave_hash' IS DISTINCT FROM actual->'clave_hash' THEN
          etiqueta := 'clave_actualizada';
      ELSIF 'activo'=ANY(cambios) OR 'activa'=ANY(cambios) THEN
          etiqueta := CASE WHEN coalesce(actual->>'activo',actual->>'activa')::boolean THEN 'activacion' ELSE 'desactivacion' END;
      ELSIF 'estado'=ANY(cambios) THEN
          etiqueta := 'cambio_estado';
      ELSIF 'fecha_hora'=ANY(cambios) AND TG_ARGV[0]='cita' THEN
          etiqueta := 'reprogramacion';
      END IF;
      IF cardinality(cambios)=0 AND etiqueta='update' THEN RETURN NULL; END IF;
    END IF;

    INSERT INTO public.nexo_auditoria(id_usuario,operacion,entidad,id_registro,id_sede,campos,accion)
    VALUES (actor,TG_OP,TG_ARGV[0],(fila->>TG_ARGV[1])::int,sede,cambios,etiqueta);
    RETURN NULL;
END $$;

CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE OR DELETE ON paciente_publico
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('paciente','id_paciente','nombres,apellidos,fecha_nacimiento,sexo,id_sede_registro');
-- Las altas y bajas de contacto se registran con la ficha principal.
CREATE TRIGGER nexo_auditar AFTER UPDATE ON paciente_sensible
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('paciente','id_paciente','dni,telefono,correo,direccion,grupo_sanguineo,alergias');
CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE OR DELETE ON nexo_usuario
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('usuario','id_usuario','nombre,rol,activo,id_sede,id_medico');
CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE OR DELETE ON medico
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('medico','id_medico','nombres,apellidos,dni,colegiatura,telefono,correo,activo,id_especialidad,id_sede');
CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE OR DELETE ON especialidad
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('especialidad','id_especialidad','nombre,activa');
CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE OR DELETE ON medico_horario
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('horario','id_horario','dia,inicio_min,fin_min,intervalo_min,activo');
CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE ON atencion_medica
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('atencion','id_atencion','version');
CREATE TRIGGER nexo_auditar AFTER UPDATE ON sede
FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro('sede','id_sede','nombre,region');
DO $$
DECLARE tabla text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['cita_ica','cita_lima','cita_arequipa'] LOOP
    EXECUTE format('CREATE TRIGGER nexo_auditar AFTER INSERT OR UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION nexo_auditar_registro(''cita'',''id_cita'',''id_paciente,id_medico,fecha_hora,estado,motivo'')',tabla);
  END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION nexo_auditar_registro() FROM PUBLIC;
COMMIT;
