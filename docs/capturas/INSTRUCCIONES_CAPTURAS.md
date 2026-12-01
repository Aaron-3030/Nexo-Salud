# Nexo Salud · Índice de capturas

Capturas de Chrome sobre la aplicación local y PostgreSQL 18.6, con datos ficticios de la semilla académica y cuentas temporales. Las pantallas muestran la aplicación ejecutada. La revisión del catálogo de Neon indicó PostgreSQL 18.7 y se documenta por separado.

| Captura | Funcionalidad | Concepto que respalda |
|---|---|---|
| [01 · Inicio de sesión](01_login.png) | Acceso con formulario vacío | Autenticación persistente |
| [02 · Inicio de administración](02_inicio_administrador.png) | Indicadores y accesos administrativos | Menú por permisos |
| [03 · Inicio de recepción](03_inicio_recepcion.png) | Indicadores de Ica y próxima cita | Alcance por sede |
| [04 · Inicio de medicina](04_inicio_medico_oscuro.png) | Agenda personal en tema oscuro | Alcance por profesional |
| [05 · Inicio de supervisión](05_inicio_supervisor_oscuro.png) | Indicadores agrupados en tema oscuro | Acceso a reportes |
| [06 · Pacientes](06_pacientes.png) | Fichas ficticias de la sede | Reconstrucción de datos |
| [07 · Registro de cita](07_registro_cita.png) | Formulario de cita desde Inicio | Validación y disponibilidad |
| [08 · Calendario](08_calendario.png) | Agenda con reservas ficticias | Consulta por sede y fecha |
| [09 · Profesionales](09_profesionales.png) | Catálogo de profesionales | Relaciones de sede y especialidad |
| [10 · Especialidades](10_especialidades.png) | Catálogo de especialidades | Normalización |
| [11 · Horarios](11_horarios.png) | Bloques y citas asociadas | Disponibilidad e integridad |
| [12 · Historial clínico ficticio](12_historial_clinico.png) | Atención consultada por medicina | Confidencialidad y trazabilidad |
| [13 · Reportes](13_reportes.png) | Indicadores y especialidades | Agrupación histórica |
| [14 · Registro de actividad](14_auditoria.png) | Operaciones registradas | Triggers de auditoría |
| [15 · Usuarios y permisos](15_usuarios.png) | Gestión de cuentas ficticias | Roles y alcances |
| [16 · Reversión](16_rollback.png) | Confirmación de cero fichas de prueba guardadas | Atomicidad y rollback |
| [17 · Recepción en móvil](17_recepcion_movil.png) | Inicio de la sede a 390 px | Interfaz adaptable |

## Evidencia reproducible de PostgreSQL

- **Modelo y diccionario.** Incluyen las referencias de especialidad vigente, especialidad histórica y las claves entre cita y atención. [Informe académico](../INFORME_AMPLIACION.md).
- **Fragmentos, `JOIN`, `UNION ALL`, claves y restricciones.** Use las consultas agregadas de la guía y `sql/04_verificacion.sql` sobre una base ficticia. [Guía de sustentación](../DEMOSTRACION_NEXO.md).
- **Transacciones, concurrencia y auditoría.** La guía incluye una demostración local de `COMMIT` y `ROLLBACK`. Las pruebas de PostgreSQL reproducen escrituras concurrentes, fallos intermedios y creación de eventos mediante triggers. [Pruebas](../../tests/README.md).
- **Índices, planes y migraciones.** Las mediciones guardan planes reales y medianas. El inventario incluye el seguimiento de las ocho migraciones y la comparación de índices. [Planes](../EXPLAIN_RESULTADOS.json) · [Inventario](../INVENTARIO_NEON.md).

Para repetir las capturas, use una base local descartable y revise que el navegador muestre únicamente registros ficticios. Mantenga fuera de la imagen el gestor de contraseñas, terminales con variables de entorno, tokens, hashes y cadenas de conexión. Si presenta Neon, use conteos o metadatos sin datos de usuarios. Para consultar la versión del motor use `SHOW server_version;`.
