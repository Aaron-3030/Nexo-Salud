# Nexo Salud · Inventario de Neon

## Estado consolidado

Comparación de solo lectura entre PostgreSQL 18.7 en Neon y PostgreSQL 18.6 local después de aplicar las migraciones 13 y 14.

| Grupo | Neon | Local | Diferencia |
|---|---:|---:|---|
| Esquemas inventariados | 1 | 1 | Ninguna en el esquema de aplicación `public`. |
| Relaciones y columnas | 27 / 160 | 27 / 160 | Mismos tipos, nulabilidad, valores predeterminados e identidades. |
| Restricciones | 203 | 203 | Mismas claves, exclusiones, unicidad y verificaciones. |
| Vistas, funciones y triggers | 2 / 4 / 18 | 2 / 4 / 18 | Mismas definiciones de aplicación. |
| Secuencias y extensiones | 8 / 3 | 8 / 3 | Mismos objetos nominales. |
| Índices | 52 | 63 | La base desechable también aplica `06_optimizaciones.sql`. |
| Privilegios efectivos | 19 objetos | 19 objetos | Diferencias en 15 objetos entre el rol de ejecución de Neon y el propietario local. La ejecución en Neon tiene lectura de auditoría. |
| Migraciones | 8 | 8 | Huellas coincidentes. Las migraciones 07–12 constan como verificadas en Neon y ejecutadas en la instalación local. |

Los 11 índices adicionales son `idx_cita_{arequipa,ica,lima}_{estado,fecha_hora,medico}`, `idx_paciente_publico_apellidos_nombres` e `idx_paciente_publico_sede`. Entre los 52 índices comunes, las claves de cada fragmento, las exclusiones GiST y los índices de médico y hora de las citas activas sostienen integridad y disponibilidad. El índice GIN de nombres de pacientes está instalado en ambos entornos y respalda la búsqueda con coincidencias parciales. Las claves del paciente permiten el `JOIN`. Historial, catálogo de especialidades y auditoría comparten sus índices por profesional, paciente, especialidad, sede y fecha según corresponda.

El índice local por apellidos y nombres tiene otro propósito que el GIN. Los índices simples por médico se solapan parcialmente con los índices de reservas activas y con las claves compuestas, pero cubren consultas distintas. La comparación no detectó índices con otra definición bajo los mismos nombres. Los ensayos del plan de próxima cita usaron los índices locales de base y, por separado, tres índices parciales candidatos. El mayor ahorro observado en esa consulta fue de 0.113 ms. El reporte por especialidad histórica también se midió con el mismo conjunto local y superó al criterio anterior en los volúmenes ensayados. Estos resultados no aíslan el efecto de cada índice de `06` ni extrapolan el rendimiento a Neon. Se conservan los índices de Neon y no se propone una migración adicional. Consulte las consultas, los planes y las condiciones en [EXPLAIN_RESULTADOS.json](EXPLAIN_RESULTADOS.json).

La migración 13 retiró `medico.especialidad` y conservó la relación `medico.id_especialidad`. La 14 añadió claves foráneas históricas en los tres fragmentos de citas y en `atencion_medica`, dos funciones, cuatro triggers y una columna en la vista `v_cita`. Se comprobaron el respaldo previo y las huellas del contenido conservado. Las 46 citas previas tienen especialidad histórica sin determinar. Las ocho cuentas activas se conservaron. Se añadieron 30 bloques a los seis profesionales sin horario y quedaron nueve profesionales cubiertos con 39 bloques activos. Repetir la previsualización produjo cero bloques pendientes.

Para reproducir el inventario configure `DATABASE_URL` y `NEXO_COMPARACION_LOCAL_URL` en el entorno y ejecute `node scripts/comparar-esquemas.js`. El script comunica las diferencias sin mostrar conexiones ni contenido de usuarios.

## Instantánea de la auditoría anterior

Instantánea de solo lectura del 30 de noviembre de 2026. PostgreSQL 18.7. La conexión configurada para el arranque usa el endpoint agrupado de Neon y un rol que puede leer la auditoría y carece de permisos para insertarla, editarla o borrarla.

## Entornos y migraciones

- El modelo principal corresponde a las migraciones 07–12. En la lectura inicial no existía `nexo_migracion`. Con autorización se creó el registro y se anotaron las seis como `verificada` por catálogo. El rol de la aplicación puede leerlo. Las migraciones se conservaron tal como estaban aplicadas.
- La preparación local incluye los 11 índices auxiliares de `06_optimizaciones.sql`, que no figuraban en el catálogo inicial de Neon. La migración 12 añade un índice GIN para búsqueda parcial y sí estaba presente. Las mediciones documentadas describen el PostgreSQL local con su juego de índices y datos sintéticos.
- La suite `test:postgres` recrea el esquema 01, 02, 03, 06 y las migraciones 07–12 en PostgreSQL 18 local. Su horario de ejemplo y cuentas temporales se usan en esa base. El benchmark añade índices candidatos y datos sintéticos en su base descartable.
- La suite de extremo a extremo aislada usa 01, 02, 03 y 06 para conservar la verificación histórica de fragmentación. SQLite reproduce un subconjunto del esquema base y la API en memoria usa dobles de prueba.
- Las tablas `paciente_origen` y `cita_origen` también existen en Neon como base de la demostración académica inicial. La operación ordinaria usa los fragmentos y las vistas.
- La columna `medico.especialidad` existía en la instantánea. No se encontró divergencia con `especialidad.nombre`.

## Cobertura observada

| Sede | Profesionales | Con horario activo | Citas futuras programadas |
|---|---:|---:|---:|
| Sede Ica | 3 | 0 | 0 |
| Sede Lima | 3 | 0 | 1 |
| Sede Arequipa | 3 | 0 | 0 |

La cuenta activa en la lectura inicial tenía rol de administración sin sede ni profesional asociado. Con autorización se creó una cuenta de recepción y una médica por sede, además de supervisión. Se verificaron las siete en el puerto 3000. La carga autorizada añadió nueve bloques repartidos entre tres profesionales existentes. La auditoría excluyó contraseñas, hashes, tokens y nombres de personas.

## Objetos de aplicación

### Tablas

`atencion_medica`, `atencion_revision`, `cita_arequipa`, `cita_ica`, `cita_lima`, `cita_origen`, `especialidad`, `medico`, `medico_horario`, `nexo_auditoria`, `nexo_sesion`, `nexo_usuario`, `paciente_origen`, `paciente_publico`, `paciente_sensible`, `sede`.

### Vistas

`v_cita`, `v_paciente`.

### Secuencias

`atencion_medica_id_atencion_seq`, `especialidad_id_especialidad_seq`, `medico_horario_id_horario_seq`, `medico_id_medico_seq`, `nexo_auditoria_id_evento_seq`, `nexo_usuario_id_usuario_seq`, `seq_cita`, `seq_paciente`.

### Índices

`atencion_medica_id_sede_id_cita_key`, `atencion_medica_pkey`, `atencion_revision_pkey`, `cita_arequipa_id_cita_id_paciente_id_medico_id_sede_key`, `cita_arequipa_pkey`, `cita_ica_id_cita_id_paciente_id_medico_id_sede_key`, `cita_ica_pkey`, `cita_lima_id_cita_id_paciente_id_medico_id_sede_key`, `cita_lima_pkey`, `cita_origen_pkey`, `especialidad_pkey`, `ex_cita_arequipa_hora`, `ex_cita_ica_hora`, `ex_cita_lima_hora`, `idx_atencion_medico_sede_fecha`, `idx_atencion_paciente_fecha`, `idx_auditoria_fecha`, `idx_auditoria_sede`, `idx_auditoria_usuario`, `idx_cita_arequipa_paciente`, `idx_cita_ica_paciente`, `idx_cita_lima_paciente`, `idx_medico_especialidad`, `idx_medico_horario_medico`, `idx_nexo_busqueda_paciente`, `idx_nexo_sesion_usuario`, `idx_nexo_sesion_vence`, `idx_paciente_publico_creado`, `medico_colegiatura_key`, `medico_dni_key`, `medico_horario_id_medico_dia_int4range_excl`, `medico_horario_pkey`, `medico_pkey`, `nexo_auditoria_pkey`, `nexo_sesion_pkey`, `nexo_usuario_id_medico_key`, `nexo_usuario_pkey`, `nexo_usuario_usuario_key`, `paciente_origen_pkey`, `paciente_publico_pkey`, `paciente_sensible_pkey`, `sede_nombre_key`, `sede_pkey`, `uq_cita_arequipa_medico_hora`, `uq_cita_ica_medico_hora`, `uq_cita_lima_medico_hora`, `uq_cita_origen_medico_hora`, `uq_especialidad_nombre`, `uq_medico_sede`, `uq_paciente_origen_dni`, `uq_paciente_sensible_dni`.

### Funciones y triggers

`nexo_auditar_registro`, `nexo_validar_horario_cita`.

| Tabla | Trigger | Función |
|---|---|---|
| `atencion_medica` | `nexo_auditar` | `nexo_auditar_registro` |
| `cita_arequipa` | `nexo_auditar` | `nexo_auditar_registro` |
| `cita_arequipa` | `nexo_horario_cita` | `nexo_validar_horario_cita` |
| `cita_ica` | `nexo_auditar` | `nexo_auditar_registro` |
| `cita_ica` | `nexo_horario_cita` | `nexo_validar_horario_cita` |
| `cita_lima` | `nexo_auditar` | `nexo_auditar_registro` |
| `cita_lima` | `nexo_horario_cita` | `nexo_validar_horario_cita` |
| `especialidad` | `nexo_auditar` | `nexo_auditar_registro` |
| `medico` | `nexo_auditar` | `nexo_auditar_registro` |
| `medico_horario` | `nexo_auditar` | `nexo_auditar_registro` |
| `nexo_usuario` | `nexo_auditar` | `nexo_auditar_registro` |
| `paciente_publico` | `nexo_auditar` | `nexo_auditar_registro` |
| `paciente_sensible` | `nexo_auditar` | `nexo_auditar_registro` |
| `sede` | `nexo_auditar` | `nexo_auditar_registro` |

### Restricciones por tabla

- **atencion_medica**. `atencion_medica_cita_arequipa_ref_id_paciente_id_medico_id_fkey`, `atencion_medica_cita_ica_ref_id_paciente_id_medico_id_sede_fkey`, `atencion_medica_cita_lima_ref_id_paciente_id_medico_id_sed_fkey`, `atencion_medica_diagnostico_check`, `atencion_medica_id_medico_id_sede_fkey`, `atencion_medica_id_paciente_fkey`, `atencion_medica_id_sede_check`, `atencion_medica_id_sede_id_cita_key`, `atencion_medica_pkey`, `atencion_medica_registrado_por_fkey`.
- **atencion_revision**. `atencion_revision_id_atencion_fkey`, `atencion_revision_id_usuario_fkey`, `atencion_revision_justificacion_check`, `atencion_revision_pkey`.
- **cita_arequipa**. `cita_arequipa_duracion_min_check`, `cita_arequipa_id_cita_id_paciente_id_medico_id_sede_key`, `cita_arequipa_id_paciente_fkey`, `cita_arequipa_pkey`, `ck_cita_arequipa_estado`, `ck_cita_arequipa_sede`, `ex_cita_arequipa_hora`, `fk_cita_arequipa_medico_sede`.
- **cita_ica**. `cita_ica_duracion_min_check`, `cita_ica_id_cita_id_paciente_id_medico_id_sede_key`, `cita_ica_id_paciente_fkey`, `cita_ica_pkey`, `ck_cita_ica_estado`, `ck_cita_ica_sede`, `ex_cita_ica_hora`, `fk_cita_ica_medico_sede`.
- **cita_lima**. `cita_lima_duracion_min_check`, `cita_lima_id_cita_id_paciente_id_medico_id_sede_key`, `cita_lima_id_paciente_fkey`, `cita_lima_pkey`, `ck_cita_lima_estado`, `ck_cita_lima_sede`, `ex_cita_lima_hora`, `fk_cita_lima_medico_sede`.
- **cita_origen**. `cita_origen_id_paciente_fkey`, `cita_origen_pkey`, `ck_cita_origen_estado`, `fk_cita_origen_medico_sede`.
- **especialidad**. `especialidad_nombre_check`, `especialidad_pkey`.
- **medico**. `medico_colegiatura_key`, `medico_dni_check`, `medico_dni_key`, `medico_id_especialidad_fkey`, `medico_id_sede_fkey`, `medico_pkey`, `uq_medico_sede`.
- **medico_horario**. `medico_horario_check`, `medico_horario_dia_check`, `medico_horario_fin_min_check`, `medico_horario_id_medico_dia_int4range_excl`, `medico_horario_id_medico_id_sede_fkey`, `medico_horario_inicio_min_check`, `medico_horario_intervalo_min_check`, `medico_horario_pkey`.
- **nexo_auditoria**. `nexo_auditoria_id_sede_fkey`, `nexo_auditoria_id_usuario_fkey`, `nexo_auditoria_operacion_check`, `nexo_auditoria_pkey`.
- **nexo_sesion**. `nexo_sesion_id_usuario_fkey`, `nexo_sesion_pkey`.
- **nexo_usuario**. `nexo_usuario_check`, `nexo_usuario_check1`, `nexo_usuario_id_medico_id_sede_fkey`, `nexo_usuario_id_medico_key`, `nexo_usuario_id_sede_fkey`, `nexo_usuario_nombre_check`, `nexo_usuario_pkey`, `nexo_usuario_rol_check`, `nexo_usuario_usuario_check`, `nexo_usuario_usuario_key`.
- **paciente_origen**. `ck_paciente_origen_dni`, `ck_paciente_origen_gs`, `ck_paciente_origen_sexo`, `paciente_origen_id_sede_registro_fkey`, `paciente_origen_pkey`, `uq_paciente_origen_dni`.
- **paciente_publico**. `ck_paciente_publico_sexo`, `paciente_publico_id_sede_registro_fkey`, `paciente_publico_pkey`.
- **paciente_sensible**. `ck_paciente_sensible_dni`, `ck_paciente_sensible_gs`, `paciente_sensible_id_paciente_fkey`, `paciente_sensible_pkey`, `uq_paciente_sensible_dni`.
- **sede**. `sede_nombre_key`, `sede_pkey`.

La lista de restricciones resume claves, verificaciones y exclusiones. El catálogo también contiene restricciones `NOT NULL` en las columnas obligatorias de cada tabla y los objetos internos de las extensiones instaladas.

Tras esta instantánea se agregó `nexo_migracion` con clave primaria por archivo, restricciones para la longitud del SHA-256 y el método, y una concesión de lectura al rol de la aplicación.

