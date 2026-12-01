-- =====================================================================
-- Script 05: TRANSACCIONES sobre los fragmentos
-- Una transacción agrupa varias sentencias: o se aplican todas (COMMIT)
-- o no se aplica ninguna (ROLLBACK). Ejecuta cada bloque por separado.
-- Requiere los scripts 01 a 03.
-- =====================================================================

-- T1. Registrar un paciente nuevo: escribe en LOS DOS fragmentos verticales.
--     La cláusula RETURNING entrega el id generado por la secuencia compartida
--     y se usa en el segundo INSERT (no depende de la sesión).
BEGIN;
WITH nuevo AS (
    INSERT INTO paciente_publico (nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro)
    VALUES ('Valeria', 'Huamán Salas', '1998-04-12', 'F', 1)
    RETURNING id_paciente
)
INSERT INTO paciente_sensible (id_paciente, dni, telefono, correo, direccion, grupo_sanguineo, alergias)
SELECT id_paciente, '90000031', '900000031', 'paciente31@correo.test', 'Av. Los Algarrobos 321, Ica', 'O+', NULL
FROM   nuevo;
COMMIT;

-- T2. Registrar una cita nueva en el fragmento de su sede (Lima = cita_lima).
BEGIN;
INSERT INTO cita_lima (id_paciente, id_medico, id_sede, fecha_hora, motivo)
VALUES (5, 4, 2, '2026-12-14 10:00:00', 'Control cardiológico');
COMMIT;

-- T3. Trasladar una cita de Ica a Lima: se MUEVE la fila de un fragmento a otro
--     (mismo id_cita, médico de Lima). Si algo falla, la cita no se pierde ni se duplica.
BEGIN;
INSERT INTO cita_lima (id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado)
SELECT id_cita, id_paciente, 5, 2, fecha_hora, motivo, estado
FROM   cita_ica
WHERE  id_cita = 27;
DELETE FROM cita_ica WHERE id_cita = 27;
COMMIT;

-- T4. ROLLBACK automático: el segundo INSERT falla (DNI repetido) y se deshace
--     TAMBIÉN el primero. El bloque DO captura el error para poder mostrar
--     el resultado de la comprobación posterior.
DO $$
BEGIN
    INSERT INTO paciente_publico (nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro)
    VALUES ('Prueba', 'Rollback', '2000-01-01', 'M', 1);
    INSERT INTO paciente_sensible (id_paciente, dni)
    VALUES (currval('seq_paciente'), '90000001');   -- DNI ya existente -> unique_violation
EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'Transacción revertida: el DNI ya existe y no quedó ningún registro a medias.';
END $$;

-- Comprobación de T4: debe devolver 0 filas (el paciente "Rollback" no existe)
SELECT * FROM paciente_publico WHERE apellidos = 'Rollback';

-- Comprobaciones de T1, T2 y T3
SELECT * FROM v_paciente WHERE dni = '90000031';
SELECT * FROM cita_lima  WHERE fecha_hora = '2026-12-14 10:00:00';
SELECT 'cita 27 en cita_ica'  AS ubicacion, COUNT(*) AS filas FROM cita_ica  WHERE id_cita = 27
UNION ALL
SELECT 'cita 27 en cita_lima', COUNT(*)               FROM cita_lima WHERE id_cita = 27;
