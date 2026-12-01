-- =====================================================================
-- Script 04: VERIFICACIÓN de la fragmentación
-- Ejecutar justo después del script 03 y ANTES de usar la aplicación:
-- cuando la app modifique datos, los fragmentos dejarán de coincidir con las
-- tablas *_origen (para restaurar el estado inicial, vuelve a ejecutar el 03).
-- Ejecuta cada consulta por separado (selecciónala y pulsa Run) para poder
-- tomar una captura de cada resultado.
-- =====================================================================

-- ---------------- FRAGMENTACIÓN HORIZONTAL (cita) ---------------------

-- H1. Distribución de filas por fragmento
SELECT 'cita_ica' AS fragmento, COUNT(*) AS filas FROM cita_ica
UNION ALL SELECT 'cita_lima',      COUNT(*) FROM cita_lima
UNION ALL SELECT 'cita_arequipa',  COUNT(*) FROM cita_arequipa
UNION ALL SELECT 'SUMA DE FRAGMENTOS', COUNT(*) FROM v_cita
UNION ALL SELECT 'cita_origen (tabla original)', COUNT(*) FROM cita_origen;

-- H2. COMPLETITUD: la unión de los fragmentos recupera la tabla original.
--     Ambas diferencias deben dar 0 filas.
SELECT 'origen menos fragmentos' AS prueba, COUNT(*) AS filas_diferentes
FROM (SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM cita_origen
      EXCEPT
      SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM v_cita) d
UNION ALL
SELECT 'fragmentos menos origen', COUNT(*)
FROM (SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM v_cita
      EXCEPT
      SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM cita_origen) d;

-- H3. DISYUNCIÓN: ningún id_cita aparece en más de un fragmento (0 filas).
SELECT id_cita, COUNT(*) AS veces
FROM   v_cita
GROUP  BY id_cita
HAVING COUNT(*) > 1;

-- H4. Criterio de fragmentación registrado en el catálogo del sistema
SELECT conrelid::regclass AS fragmento, conname AS restriccion, pg_get_constraintdef(oid) AS criterio
FROM   pg_constraint
WHERE  contype = 'c' AND conname LIKE 'ck_cita_%_sede'
ORDER  BY 1;

-- ---------------- FRAGMENTACIÓN VERTICAL (paciente) -------------------

-- V1. Cada fragmento contiene la misma cantidad de pacientes
SELECT 'paciente_publico' AS fragmento, COUNT(*) AS filas FROM paciente_publico
UNION ALL SELECT 'paciente_sensible', COUNT(*) FROM paciente_sensible
UNION ALL SELECT 'paciente_origen (tabla original)', COUNT(*) FROM paciente_origen;

-- V2. RECONSTRUCCIÓN con JOIN por la clave primaria compartida
SELECT p.id_paciente, p.nombres, p.apellidos, p.fecha_nacimiento, p.sexo,
       s.dni, s.telefono, s.correo, s.direccion, s.grupo_sanguineo, s.alergias,
       p.id_sede_registro
FROM   paciente_publico p
JOIN   paciente_sensible s ON s.id_paciente = p.id_paciente
ORDER  BY p.id_paciente;

-- V3. La reconstrucción coincide EXACTAMENTE con la tabla original
--     (ambas diferencias deben dar 0 filas).
SELECT 'origen menos reconstruida' AS prueba, COUNT(*) AS filas_diferentes
FROM (SELECT id_paciente, nombres, apellidos, fecha_nacimiento, sexo, dni, telefono, correo, direccion, grupo_sanguineo, alergias, id_sede_registro FROM paciente_origen
      EXCEPT
      SELECT id_paciente, nombres, apellidos, fecha_nacimiento, sexo, dni, telefono, correo, direccion, grupo_sanguineo, alergias, id_sede_registro FROM v_paciente) d
UNION ALL
SELECT 'reconstruida menos origen', COUNT(*)
FROM (SELECT id_paciente, nombres, apellidos, fecha_nacimiento, sexo, dni, telefono, correo, direccion, grupo_sanguineo, alergias, id_sede_registro FROM v_paciente
      EXCEPT
      SELECT id_paciente, nombres, apellidos, fecha_nacimiento, sexo, dni, telefono, correo, direccion, grupo_sanguineo, alergias, id_sede_registro FROM paciente_origen) d;

-- V4. Ningún paciente quedó sin su fragmento sensible (debe dar 0)
SELECT COUNT(*) AS pacientes_sin_fragmento_sensible
FROM   paciente_publico p
LEFT   JOIN paciente_sensible s ON s.id_paciente = p.id_paciente
WHERE  s.id_paciente IS NULL;

-- ---------------- PRUEBA DE RECHAZO (ejecutar al final y por separado) ---

-- H5. Esta sentencia DEBE FALLAR (violación de CHECK),
--     porque el médico 4 pertenece a Lima (sede 2) y no a Ica.
--     Ejecútala sola y toma captura del mensaje de error.
INSERT INTO cita_ica (id_paciente, id_medico, id_sede, fecha_hora, motivo)
VALUES (1, 4, 2, '2026-12-01 09:00:00', 'Prueba de rechazo por criterio de fragmentación');
