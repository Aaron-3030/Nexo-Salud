# Nexo Salud · Guía de sustentación para cinco integrantes

Distribución propuesta para la exposición. Preparen una base PostgreSQL local descartable con datos ficticios, migraciones 07–14 y los cuatro roles. Asignen recepción y medicina a la misma sede para el flujo principal. Comprueben con antelación que hay un horario libre y una cita ficticia iniciada para registrar la atención. La [guía de instalación](POSTGRES_MIGRACIONES.md) indica cómo preparar la base.

## Integrante 1 · Problema, objetivos y modelo

Explique cómo una clínica con varias sedes mantiene fichas, citas y atenciones con accesos delimitados. Use el [modelo entidad-relación](INFORME_AMPLIACION.md#modelo-entidad-relación) para mostrar la relación entre sede, profesional y especialidad. La especialidad se guarda una sola vez en el catálogo. Comente por qué una cita puede necesitar una referencia distinta de la especialidad actual del profesional.

```sql
SELECT s.nombre AS sede, e.nombre AS especialidad, count(*) AS profesionales
FROM medico m
JOIN sede s USING (id_sede)
JOIN especialidad e USING (id_especialidad)
GROUP BY s.nombre, e.nombre
ORDER BY s.nombre, e.nombre;
```

Cambie una especialidad de un profesional ficticio y ubique su cita previa en el reporte histórico. Explique también qué significa **Sin dato histórico**.

## Integrante 2 · Fragmentación, reconstrucción e integridad

Muestre que las citas se distribuyen por sede dentro de una instancia PostgreSQL y que la ficha se divide entre datos generales y de contacto. Verifique que el `JOIN` reconstruye todas las fichas y que la suma de los fragmentos coincide con `v_cita`.

```sql
SELECT count(*) AS fichas_completas
FROM paciente_publico p JOIN paciente_sensible s USING (id_paciente);

WITH fragmentos AS (
    SELECT id_sede, id_cita FROM cita_ica
    UNION ALL SELECT id_sede, id_cita FROM cita_lima
    UNION ALL SELECT id_sede, id_cita FROM cita_arequipa
)
SELECT id_sede, count(*) AS citas,
       count(*) - count(DISTINCT id_cita) AS repetidas_en_sede
FROM fragmentos GROUP BY id_sede ORDER BY id_sede;

SELECT conrelid::regclass AS tabla, conname, pg_get_constraintdef(oid) AS regla
FROM pg_constraint
WHERE conrelid IN ('cita_ica'::regclass, 'paciente_sensible'::regclass)
  AND contype IN ('p','f','c','x')
ORDER BY tabla, conname;
```

El `CHECK` de sede delimita cada fragmento, la clave primaria evita duplicados en la tabla y la clave compuesta valida que el médico corresponda a la sede de la cita. Use **Sedes y registros** para mostrar los totales por sede.

## Integrante 3 · Transacciones, concurrencia e integración

Siga una solicitud de registro desde la ruta y servicio de Express hasta la transacción del repositorio. Demuestre `COMMIT` y `ROLLBACK` en una sesión local con una tabla temporal que se elimina al cerrar la conexión.

```sql
CREATE TEMP TABLE nexo_ejemplo_atomicidad (id integer PRIMARY KEY);
BEGIN;
INSERT INTO nexo_ejemplo_atomicidad VALUES (1);
COMMIT;
BEGIN;
INSERT INTO nexo_ejemplo_atomicidad VALUES (2);
ROLLBACK;
SELECT id FROM nexo_ejemplo_atomicidad;
```

El resultado esperado es la fila `1`. Complete el ejemplo con **Sedes y registros → Ejecutar prueba**, habilitada solo para la demostración académica local. La operación intenta escribir en los dos fragmentos de pacientes y revierte ambos al encontrar un DNI duplicado. Explique cómo la exclusión GiST permite que solo una de dos reservas concurrentes para el mismo horario se confirme. En el ensayo muestre la prueba E2E que envía ambas solicitudes y comprueba una sola reserva.

## Integrante 4 · Roles y flujo de atención

| Rol | Acción en pantalla |
|---|---|
| Administración | Prepara cuentas, especialidades, profesionales y horarios. |
| Recepción | Registra o localiza una ficha, consulta disponibilidad y agenda o reprograma la cita. |
| Medicina | Abre su agenda, registra la atención de una cita iniciada y consulta su historial. |
| Supervisión | Filtra los reportes, descarga resúmenes y revisa la actividad. |

Muestre el menú por perfil, la próxima cita en Recepción y Medicina, el calendario por día, semana y mes, el cambio de tema y el menú móvil. Este resumen permite comprobar el alcance de las cuentas de demostración sin listar nombres de acceso ni credenciales.

```sql
SELECT rol, count(*) FILTER (WHERE activo) AS cuentas_activas,
       count(*) FILTER (WHERE id_sede IS NOT NULL) AS acotadas_a_sede
FROM nexo_usuario GROUP BY rol ORDER BY rol;
```

## Integrante 5 · Seguridad, auditoría y rendimiento

Pruebe por qué el rol de recepción queda acotado a su sede y por qué un administrador carece de acceso al contenido clínico. Explique qué guarda un trigger de auditoría, cómo se propaga el actor desde la transacción y qué valida la suite de PostgreSQL.

```sql
SELECT tgrelid::regclass AS tabla, tgname, tgfoid::regprocedure AS funcion
FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'nexo_auditar'
ORDER BY tabla;
SELECT entidad, operacion, count(*) AS eventos
FROM nexo_auditoria GROUP BY entidad, operacion ORDER BY entidad, operacion;
SELECT archivo, metodo FROM nexo_migracion ORDER BY archivo;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id_cita, fecha_hora FROM v_cita
WHERE id_sede = 1 AND estado = 'PROGRAMADA'
  AND fecha_hora >= CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima'
ORDER BY fecha_hora, id_cita LIMIT 1;
```

Comente el coste, las filas observadas, el tiempo y la elección del índice. Distinga esta consulta mínima del plan exacto de la API y compare las medianas medidas con 1 000, 10 000 y 50 000 casos. [Planes reales](EXPLAIN_RESULTADOS.json) · [Índice de capturas](capturas/INSTRUCCIONES_CAPTURAS.md).

## Preparación de la exposición

- Para mostrar la validación de una ficha, abra **Registrar paciente**, intente escribir una letra y trate de avanzar con siete dígitos. Con `NEXO_DNI_DEMO=true`, complete `00000000` para ver cómo se sugieren nombres ficticios. Use otro DNI de prueba para mostrar la captura manual.
- Para explicar la recuperación, genere una copia de la base ficticia con `scripts/respaldar-postgres.ps1`, verifique la huella y restaure en otra base. Compare los conteos del origen y de la copia recuperada. [Procedimiento de respaldo](POSTGRES_MIGRACIONES.md#respaldo-y-recuperación).
- Use las capturas como respaldo si falla la presentación en directo. Muestre las consultas con datos ficticios, sin credenciales, nombres de usuario, diagnósticos reales ni conexiones visibles.
- Ensaye primero los cuatro accesos y el cambio de sesión. Pruebe la disponibilidad para la fecha de la exposición.
- Consulte el [informe académico](INFORME_AMPLIACION.md) y ejecute `npm run test:entrega` con `TEST_DATABASE_URL` local.
