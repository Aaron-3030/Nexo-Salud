# Nexo Salud · Seguimiento de implementación

## Línea base

- Rama de trabajo `feature/codex-mejoras`, HEAD `390a1ed`, remoto `Aaron-3030/BD_clinica`. Hay cambios locales previos que forman parte de la línea base.
- Node.js 24.21.0, Express, PostgreSQL mediante `pg` y frontend HTML/CSS/JS por módulos.
- El esquema de partida usa dos fragmentos verticales de pacientes y tres tablas de citas por sede, en una instancia PostgreSQL. Los scripts 01–03 son de instalación y demostración, con operaciones destructivas.
- Ya existen CRUD de pacientes y citas, catálogos de lectura, sesiones de demostración, paginación, revisión de registros y temas claro/oscuro.
- Línea base del 30 de noviembre de 2026. 316 pruebas locales aprobadas, 0 fallos, 0 omisiones. La ampliación se verificó sobre un clúster temporal de PostgreSQL 18.6 con datos ficticios.

## Secuencia

| Fase | Estado | Resultado |
|---|---|---|
| Diagnóstico y planificación | Completa | Línea base, dependencias y restricciones registradas. |
| Modelo y usuarios | Verificada localmente | Migraciones 07 a 12 aplicadas, administración de cuentas y permisos por rol y sede. |
| Profesionales y horarios | Verificada localmente | Catálogos y validación transaccional de disponibilidad, incluso ante reservas simultáneas. |
| Historial clínico | Verificada localmente | Atención ligada a la cita, filtros dentro del ámbito médico y correcciones trazables. Se probó la reversión de un fallo intermedio. |
| Registro de actividad | Verificada localmente | Triggers, atribución y acceso de solo lectura a la auditoría para el rol de ejecución. |
| Calendario | Verificada localmente | Agenda por periodo y creación con el formulario de citas existente. |
| Reportes | Verificada localmente | Agregados de PostgreSQL, filtros, CSV y permisos. |
| Rendimiento | Medido localmente | Ocho consultas y tres volúmenes. Se adoptó el índice GIN de búsqueda. |
| Documentación y calidad | Completa en local | Informe técnico, guía de migración, contrato API, demostración y resultados de pruebas. |
| Activación en Neon principal | Aplicada y verificada | Migraciones 07–12, respaldo previo validado, rol de base de datos limitado y primera cuenta administradora. Se comparó el contenido de las 31 fichas y 46 citas antes y después. |

## Decisiones

- Probar primero en un clúster aislado. Tras la autorización, aplicar las migraciones en Neon y activar el modelo ampliado en el proyecto local después de crear y probar el primer administrador. Cada instalación conserva su propia configuración.
- Una cuenta tiene un rol fijo. Recepción tiene sede y medicina tiene sede y profesional asociado. La asignación se valida en el servidor. Los permisos de administración y consulta clínica son independientes.
- Conservar los fragmentos, vistas y capas actuales. Normalizar especialidades con una asociación por médico y guardar el historial como entidad central protegida, con referencia a la cita original por sede.

## Evidencia de la ampliación inicial

| Verificación | Resultado |
|---|---|
| `npm run test:todo` | 316 aprobadas, 0 fallos, 0 omitidas. |
| `npm run test:postgres` | 11 aprobadas, 0 fallos, 0 omitidas. Se ejecutaron las migraciones y las restricciones de PostgreSQL. |
| `npm run test:e2e` | 24 aprobadas, 0 fallos, 0 omitidas. Se ejecutó el flujo anterior por HTTP sobre otra base local con PostgreSQL 18.6. |
| Chrome | Acceso y cierre de sesión de administración, recepción y medicina. Se probó el menú móvil, la agenda diaria, semanal y mensual, la apertura del formulario desde un horario y la atención clínica desde la cita. Se revisaron acceso, usuarios, profesionales, actividad, reportes, calendario e historial a 360, 390, 768, 1024, 1440 y 1920 px. Se comprobó el cambio de tema y no se registraron excepciones JavaScript en estos recorridos. |
| `EXPLAIN (ANALYZE, BUFFERS)` | Planes y muestras en [EXPLAIN_RESULTADOS.json](EXPLAIN_RESULTADOS.json). Con 50 000 filas, la búsqueda pasó de 14,106 a 0,762 ms de mediana. Los índices candidatos de agenda se descartaron por su efecto pequeño o nulo. |

- Las primeras pruebas de motor real detectaron un tipo ambiguo en la generación de horas y una unión que referenciaba una sede ambigua. Se ajustaron las consultas y las suites se repitieron.
- Las pruebas de extremo a extremo ahora requieren un destino explícito. La revisión de credenciales comparó los archivos disponibles para Git con los secretos locales sin imprimirlos. Se sustituyó una URI de referencia con contraseña enmascarada en el informe anterior por un ejemplo completo.
- GitHub Actions quedó configurado en la rama local. La ejecución en GitHub se puede verificar cuando se autorice publicar los cambios.

Durante la activación inicial se conservaron las fichas y citas anteriores. Se verificó la administración por HTTP y el rechazo del acceso administrativo al historial clínico. El rol de conexión carece de permisos de escritura en la auditoría. Las pruebas para esta fase precedieron a la auditoría correctiva.

## Auditoría correctiva

| Fase | Resultado |
|---|---|
| Estado inicial y entornos | Rama `feature/codex-mejoras`. Se partió del historial de 316 pruebas auxiliares, 11 de PostgreSQL y 24 E2E. El arranque ya usaba Neon. La primera repetición de la suite antigua dependía indebidamente de la configuración ampliada del equipo. |
| Inventario de Neon | Se consultaron catálogo, roles, horarios y permisos en solo lectura. Las migraciones 07–12 estaban presentes. La base local agrega los índices de `06_optimizaciones.sql` y los datos desechables. |
| Seguridad y consolidación | Arranque con cuentas persistentes. Compatibilidad de las cuentas fijas confinada a pruebas aisladas. Medicina solo ve su propio catálogo, agenda e historial. Recepción usa su sede. El rol SQL de la aplicación mantiene la auditoría en solo lectura. |
| Redundancias | Se centralizó la consulta de médicos por alcance en el repositorio del catálogo. Se retiraron el panel anterior y sus estilos sin referencias. El catálogo de especialidades es la fuente principal y el texto de compatibilidad se sincroniza al renombrar. |
| Profesionales y operación | Se impide cambiar horarios, desactivar profesionales o desactivar especialidades si se afectan citas futuras. Se revocan las sesiones clínicas al desactivar al profesional. |
| Preparación autorizada | Se registraron las seis migraciones comprobadas, sin reejecutarlas. Se crearon siete cuentas académicas y nueve bloques de horario para tres profesionales existentes. Se validó cada cuenta nueva en el puerto 3000. |
| Inicio y navegación | Resúmenes por rol, acciones rápidas, gráficos con datos reales, menú por permisos, calendario adaptable, ficha de cuenta y ayudas de roles. La tasa de cancelación mantiene su denominador al filtrar por estado. |
| Entrega | Guía única, inventario, contrato actualizado y script con lista permitida para un ZIP fuera del proyecto. El ZIP anterior incluía `.env`, `.git` y `node_modules` y se conservó como evidencia local. |

### Evidencia de la auditoría anterior

| Verificación | Resultado |
|---|---|
| Unitarias, API en memoria, frontend y SQLite | 317 aprobadas, 0 fallos, 0 omisiones. |
| PostgreSQL real, esquema ampliado | 12 aprobadas, 0 fallos, 0 omisiones. |
| Extremo a extremo del contrato histórico | 24 aprobadas, 0 fallos, 0 omisiones. |
| Protección operativa de las pruebas | El comando E2E rechazó una URL remota ficticia antes de preparar la base. Las suites crearon sus propias bases locales. |
| Instalación y demostración | En una base descartable se aplicaron las seis migraciones con el ejecutor. Una segunda ejecución conservó sus registros. El aprovisionamiento de siete cuentas y nueve horarios se repitió sin duplicados. |
| Chrome y accesibilidad básica | 276 comprobaciones de pantalla con datos ficticios en los cuatro roles, 360, 390, 768, 1024, 1440 y 1920 px, y los dos temas. Se verificaron la persistencia del tema, el menú móvil y la apertura del formulario de citas desde Inicio. Cero excepciones JavaScript en el recorrido. |
| Neon, puerto 3000 | Inicio de sesión con cada una de las siete cuentas nuevas. Ocho cuentas activas en total, seis migraciones verificadas y nueve bloques de horario. La revisión posterior encontró cubiertas las citas programadas futuras existentes. |

### Archivos principales de la auditoría

- Acceso y permisos. `src/config/clinica.js`, `src/middlewares/control-acceso.js`, `src/controllers/medico.controller.js`, `src/controllers/profesional.controller.js`, `src/routes/profesional.routes.js`, `src/services/usuario.service.js`, `src/repositories/usuario.repository.js` y `.env.example`.
- Catálogos, horarios e indicadores. `src/repositories/medico.repository.js`, `src/services/medico.service.js`, `src/repositories/profesional.repository.js`, `src/repositories/reporte.repository.js`, `src/repositories/actividad.repository.js`, `src/services/reporte.service.js` y `src/services/actividad.service.js`.
- Interfaz. `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/js/gestion.js`, `public/js/ui.js` y los módulos de inicio, pacientes, agenda, reportes, usuarios, profesionales y actividad.
- Pruebas y entrega. `tests/postgres/nexo.test.js`, `tests/e2e/neon.e2e.test.js`, auxiliares de pruebas, verificaciones de frontend, GitHub Actions, `package.json`, `package-lock.json`, `scripts/migraciones.js`, `scripts/preparar-demo.js` y `scripts/empacar-entrega.ps1`.
- Documentación. `README.md`, `tests/README.md`, el contrato de la API, el informe académico, el inventario de Neon, la guía de migraciones y este seguimiento.

## Consolidación para entrega

La consolidación partió de 353 casos aprobados en la rama `feature/codex-mejoras` con las ampliaciones existentes en el directorio de trabajo. El análisis revisó Node.js, Express, PostgreSQL y los módulos HTML, CSS y JavaScript. Neon tenía ocho cuentas activas, 46 citas y nueve bloques de horario distribuidos entre tres profesionales.

| Área | Resultado |
|---|---|
| Normalización y clasificación | 13 y 14 ensayadas en PostgreSQL local y aplicadas en Neon con autorización. En el ensayo, una divergencia intencionada hizo abortar el cambio completo. El esquema anterior se recuperó en una base de prueba. En Neon se verificó el respaldo previo mediante `pg_restore` y se compararon huellas de los registros conservados. Las 46 citas anteriores quedaron sin clasificación histórica por falta de evidencia. |
| Horarios | Se añadieron 30 bloques de ejemplo a los seis profesionales sin horario. Los nueve profesionales quedaron cubiertos con 39 bloques activos. Repetir la previsualización produjo cero inserciones. |
| Próxima cita | Recepción y Medicina consultan la primera cita programada a partir de la hora local de Lima, por sede y profesional, respectivamente. Su búsqueda es independiente de las 12 filas de la lista diaria. Se verificó con citas de mañana, citas canceladas y más de 12 registros anteriores. |
| Integridad y rendimiento | PostgreSQL conservó la fragmentación, reconstrucción, claves, validación de horarios y auditoría. El esquema final es equivalente en objetos de aplicación. Los 11 índices del entorno auxiliar quedan en PostgreSQL local tras comparar los planes y el coste real. [Inventario de Neon](INVENTARIO_NEON.md) · [Mediciones y planes](EXPLAIN_RESULTADOS.json). |
| Acceso y legados | Las cuentas persistentes y los permisos se comprueban en el backend. Se retiró el selector y el almacenamiento de acceso fijo del servidor. Las pruebas de contrato anteriores usan un doble de acceso propio. |
| Presentación y documentación | Se conserva la identidad visual. El indicador de sedes describe el número de sedes registradas y la ficha de horarios cabe en pantallas estrechas. El README, el contrato, el manual de instalación, el informe académico, el inventario y la guía para cinco integrantes reflejan la instalación final. |

### Calidad y alcance por rol

| Verificación | Resultado |
|---|---|
| `npm run test:entrega` | 317 casos de unitarias, API en memoria, frontend y SQLite, 14 del modelo ampliado y 24 del contrato histórico en PostgreSQL. |
| Administración | Acceso persistente, Inicio, gestión de usuarios, especialidades y horarios, permisos, auditoría y rechazo del historial clínico. |
| Recepción | Alcance de sede, alta y actualización de paciente, disponibilidad, reserva, reprogramación, cancelación, calendario y próxima cita. |
| Medicina | Agenda propia y próxima atención, consulta autorizada, registro atómico y corrección clínica, cambio de estado y restricción entre perfiles. |
| Supervisión | Inicio, filtros de fecha y sede, reportes, CSV, actividad y restricciones de escritura. |
| Interfaz | 312 comprobaciones de pantalla en Chrome y 17 capturas, con cero errores de consola en el recorrido. Se revisaron Inicio y los módulos de los cuatro perfiles en 360, 390, 768, 1024, 1440 y 1920 px, en ambos temas. El recorrido incluyó Mi cuenta, especialidades, horarios, menú móvil, formulario de cita, acciones por rol, persistencia del tema y transición entre sesiones. [Índice de capturas](capturas/INSTRUCCIONES_CAPTURAS.md). |
| Integración continua | GitHub Actions configurado con Node.js 24 y PostgreSQL 18. La ejecución remota requiere publicar los cambios con autorización. |

### Inventario de cambios de esta etapa

- **Nuevos.** `sql/migraciones/13_especialidad_normalizada.sql`, `sql/migraciones/14_especialidad_historica.sql`, `scripts/comparar-esquemas.js`, `tests/helpers/acceso-historico.js` y las 17 imágenes del índice.
- **Actualizados.** `src/app.js`, `src/config/database.js`, middleware de acceso y permisos, las rutas de catálogo, citas y pacientes, y los repositorios de médicos, profesionales y reportes. La interfaz cambió en `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/js/modules/citas.js` y `public/js/modules/dashboard.js`. Se actualizaron el ejecutor de migraciones, el aprovisionamiento de demostración, las mediciones, el empaquetado, CI, los comandos de pruebas, los fixtures y la documentación.
- **Retirados.** `src/config/clinica.js` pertenecía a las dos cuentas fijas. Los scripts raíz `test_part4_integration.js` y `test_part5_end_to_end.js` podían usar la conexión del entorno de trabajo y su cobertura vive en las suites aisladas. Se retiraron controles de recepción sin permiso operativo y las ramas de interfaz del selector antiguo.

### Entrega y asuntos abiertos

- El paquete se genera con `scripts/empacar-entrega.ps1` fuera del directorio y se comprueba desde una extracción separada. Excluye el archivo `.env`, el historial Git, las dependencias instaladas, archivos de credenciales y respaldos.
- El ZIP anterior incluía el archivo `.env` y quedó fuera de la entrega. Si se distribuyó, corresponde rotar el acceso de PostgreSQL de Neon y cualquier contraseña de demostración que apareciera allí o se hubiera difundido por otro canal. La rotación externa requiere autorización.
- Los horarios de Neon son ficticios para el curso. Los horarios reales requieren confirmación del centro. Las citas anteriores requieren evidencia independiente para añadirles una especialidad.
- Los cambios se mantienen en `feature/codex-mejoras`. La publicación y cualquier modificación futura de Neon requieren autorización expresa.
