-- psql -v rol_nexo=NombreDelRol -f sql/seguridad/permisos_runtime.sql
-- Ejecutar como propietario de las migraciones. El rol debe estar creado
-- previamente como no propietario, sin privilegios de creación ni superusuario.
BEGIN;
GRANT USAGE ON SCHEMA public TO :"rol_nexo";
GRANT SELECT ON sede, medico, especialidad, medico_horario, paciente_publico, paciente_sensible,
    cita_ica, cita_lima, cita_arequipa, v_cita, v_paciente, atencion_medica, atencion_revision,
    nexo_usuario, nexo_sesion, nexo_auditoria TO :"rol_nexo";
GRANT UPDATE ON sede TO :"rol_nexo";
GRANT INSERT, UPDATE ON medico, especialidad, medico_horario, nexo_usuario, atencion_medica TO :"rol_nexo";
GRANT INSERT, UPDATE, DELETE ON paciente_publico, cita_ica, cita_lima, cita_arequipa TO :"rol_nexo";
GRANT INSERT, UPDATE ON paciente_sensible TO :"rol_nexo";
GRANT INSERT ON atencion_revision TO :"rol_nexo";
GRANT INSERT, DELETE ON nexo_sesion TO :"rol_nexo";
GRANT USAGE ON SEQUENCE seq_paciente, seq_cita, medico_id_medico_seq, especialidad_id_especialidad_seq,
    medico_horario_id_horario_seq, nexo_usuario_id_usuario_seq, atencion_medica_id_atencion_seq TO :"rol_nexo";
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON nexo_auditoria FROM :"rol_nexo";
COMMIT;
