# Nexo Salud · Informe de ampliación

## Problema y objetivos

La atención multisede necesita coordinar fichas, citas, profesionales y horarios sin que las cuentas administrativas puedan consultar contenido clínico. El proyecto académico demuestra las relaciones normalizadas, la fragmentación lógica, la consistencia transaccional y la medición de consultas bajo condiciones reproducibles.

Los requisitos funcionales cubren cuentas, catálogos, disponibilidad, agenda, atenciones, registro de actividad y reportes. Los no funcionales incluyen control de acceso en el servidor, operaciones concurrentes consistentes, dos temas, navegación por teclado, diseño adaptable, trazabilidad y despliegue progresivo.

## Arquitectura y estado por módulo

El navegador usa HTML, CSS y JavaScript sin framework. Express recibe peticiones JSON, aplica autenticación y permisos, delega las reglas a servicios y ejecuta SQL parametrizado mediante repositorios y `pg`. La aplicación usa las cuentas persistentes y las pruebas históricas se ejecutan en entornos aislados.

| Módulo | Alcance del modelo ampliado |
|---|---|
| Usuarios | Alta administrativa, edición y estado, rol y sede, búsqueda, paginación, cambio propio y restablecimiento. Una modificación invalida las sesiones de la cuenta. |
| Profesionales | Alta, edición, activación y desactivación, búsqueda, filtros y revisión de citas asociadas. La colegiatura y el DNI son opcionales y únicos. Se evita el borrado ordinario. |
| Especialidades y sedes | Especialidades con estado y médicos asociados. Las tres sedes admiten edición de nombre y región. Ampliar la cantidad de sedes requiere ampliar el esquema de citas. |
| Horarios | Intervalos semanales ISO de lunes 1 a domingo 7, duración configurable y consulta de horas libres. Los cambios de asignación médica quedan sujetos a claves foráneas de citas, cuentas y horarios existentes. |
| Historial | Línea de tiempo por paciente y periodo, detalle, atención desde una cita propia y corrección justificada. El ámbito médico usa simultáneamente profesional y sede. |
| Actividad | Eventos paginados, filtro por responsable, operación, sede y fechas, y detalle de campos cambiados. |
| Calendario | Día, semana y mes con sede, médico, especialidad y estado. Las horas libres abren el formulario común de citas. |
| Reportes | Indicadores, seis agrupaciones, exportación CSV de agregados y vista de impresión. |
| Experiencia | Inicio con datos reales para cada rol, navegación agrupada por permisos, gráficos de reportes, agenda adaptable, formularios etiquetados y temas claro y oscuro. |

## Modelo entidad-relación

```mermaid
erDiagram
    SEDE ||--o{ MEDICO : asigna
    ESPECIALIDAD ||--o{ MEDICO : clasifica
    MEDICO ||--o{ MEDICO_HORARIO : ofrece
    MEDICO o|--o| NEXO_USUARIO : vincula
    SEDE o|--o{ NEXO_USUARIO : delimita
    NEXO_USUARIO ||--o{ NEXO_SESION : inicia
    PACIENTE_PUBLICO ||--|| PACIENTE_SENSIBLE : reconstruye
    PACIENTE_PUBLICO ||--o{ CITAS_POR_SEDE : agenda
    MEDICO ||--o{ CITAS_POR_SEDE : atiende
    ESPECIALIDAD o|--o{ CITAS_POR_SEDE : clasifica
    CITAS_POR_SEDE ||--o| ATENCION_MEDICA : documenta
    ESPECIALIDAD o|--o{ ATENCION_MEDICA : conserva
    ATENCION_MEDICA ||--o{ ATENCION_REVISION : conserva
    NEXO_USUARIO ||--o{ ATENCION_REVISION : registra
    NEXO_USUARIO o|--o{ NEXO_AUDITORIA : realiza
```

### Modelo relacional y diccionario

| Entidad | Claves, campos y restricciones relevantes |
|---|---|
| `sede` | PK `id_sede`. Nombre y región. |
| `especialidad` | PK `id_especialidad`. Nombre con unicidad insensible a mayúsculas y estado. |
| `medico` | PK `id_medico`. FK a especialidad y sede. DNI y colegiatura únicos cuando se proporcionan. Estado, contacto y fechas de registro. |
| `medico_horario` | PK `id_horario`, FK compuesta profesional y sede. Día ISO, inicio y fin en minutos, intervalo y estado. Exclusión GiST de solapamiento activo. |
| `paciente_publico`, `paciente_sensible` | PK compartida, con FK e integridad referencial entre ambos. La fecha de alta se registra para las nuevas fichas. |
| `cita_ica`, `cita_lima`, `cita_arequipa` | PK `id_cita`, secuencia compartida, FK a paciente, FK compuesta a médico y sede y FK opcional `id_especialidad_programada`. CHECK de sede y estado. Excluye horarios reservados que se superponen. |
| `nexo_usuario` | PK `id_usuario`, usuario único, hash, rol, estado, sede y médico según el rol. La versión de sesión invalida accesos anteriores. |
| `nexo_sesion` | Hash de token como PK, FK a usuario, versión y vencimiento. El navegador conserva el token en una cookie HttpOnly con SameSite Strict. |
| `nexo_migracion` | Registro del ejecutor, creado al aplicar o adoptar cambios con el propietario. Guarda archivo, SHA-256, método y fecha. |
| `atencion_medica` | PK `id_atencion`, un registro por cita y sede y FK opcional `id_especialidad_atencion`. Tres referencias condicionales validan que la cita, el médico y el paciente coincidan. Se almacena el contenido clínico con acceso restringido. |
| `atencion_revision` | PK `(id_atencion, version_anterior)`. FK al autor. Justificación e instantánea anterior separada de la auditoría general. |
| `nexo_auditoria` | PK `id_evento`. Operación, entidad, registro, fecha, autor, sede y nombres permitidos de campos. |

### Normalización y fragmentación

El catálogo `especialidad` es la fuente del nombre. Una relación uno a muchos permite una especialidad principal por médico. La migración 13 comprobó las referencias obligatorias y la igualdad del texto antes de retirar la columna duplicada `medico.especialidad`. La migración 14 incorporó referencias históricas opcionales. Al reservar o reprogramar se toma la especialidad del profesional asignado. Al registrar una atención se guarda la especialidad que tiene el profesional en ese momento. Los reportes usan la referencia de la atención cuando la cita ya fue atendida. Cambiar la especialidad del profesional mantiene la clasificación registrada, y un cambio del nombre en el catálogo se refleja en pantalla. Las 46 citas previas permanecen en **Sin dato histórico** mientras carezcan de una referencia comprobable. El motivo y la fecha quedan registrados al cerrar la atención.

Los fragmentos de citas residen en una sola instancia. Su reconstrucción usa `v_cita` y `UNION ALL`. La ficha de paciente usa `v_paciente` y `JOIN`. Los nuevos datos clínicos se guardan en una tabla central protegida por profesional y sede para evitar duplicar la lógica clínica en tres tablas. Las referencias generadas conservan integridad con cada fragmento.

## Transacciones y concurrencia

- El registro y la corrección clínica usan transacciones. Registrar la atención bloquea la cita, valida su relación, crea el registro y la marca atendida. Un fallo previo a la confirmación revierte el conjunto.
- La agenda mantiene el índice único parcial existente. Los triggers verifican que el profesional y la especialidad estén activos, que exista un horario y que el inicio encaje en él. Las restricciones de exclusión protegen contra reservas concurrentes. Para citas anteriores con duración desconocida se reserva una ventana de 30 minutos al calcular disponibilidad.
- La edición de un horario o la desactivación de un profesional o especialidad devuelve `409` si deja citas futuras afectadas. La interfaz pide reprogramarlas o cancelarlas antes de repetir el cambio. Desactivar a un profesional revoca sus sesiones clínicas.
- Las correcciones conservan versión anterior y justificación. El API de historial carece de una operación ordinaria de borrado.

## Permisos y credenciales

| Acción | Administración | Recepción | Médico | Supervisión |
|---|---|---|---|---|
| Administrar usuarios, profesionales y sedes | Sí | — | — | — |
| Leer y actualizar ficha administrativa | — | Su sede | — | — |
| Ver agenda | — | Su sede | Propia | — |
| Reservar, cancelar y reprogramar | — | Su sede | — | — |
| Leer y corregir historia clínica | — | — | Atenciones propias | — |
| Reportes y actividad | Sí | — | — | Sí |
| Revisión académica | Sí | — | — | Sí |

La demostración con fichas ficticias requiere una cuenta administradora y se habilita en una base aislada.

Las contraseñas persistentes usan scrypt con sal aleatoria de 16 bytes, N 65536, r 8 y p 2. Los tokens se almacenan por hash y caducan en ocho horas. El límite de 20 intentos en 15 minutos por IP vive en cada proceso, de modo que un despliegue con varias réplicas necesitaría un mecanismo compartido. Las rutas aplican permisos y validación del servidor. Los formularios usan JSON, la cookie tiene SameSite Strict y la aplicación rechaza escrituras web de otro origen.

## Auditoría

La función `nexo_auditar_registro` usa `NEW`, `OLD`, `TG_OP` y JSONB para comparar los campos permitidos. Los triggers cubren pacientes, citas, profesionales, horarios, especialidades, usuarios, sedes y atenciones. El backend establece `nexo.actor` dentro de la transacción en la misma conexión. El evento registra los nombres de campos y la operación. El diagnóstico, la contraseña, el token y los valores modificados se excluyen del registro de actividad.

El rol PostgreSQL de ejecución solo recibe lectura de `nexo_auditoria`. Un evento forma parte de la transacción y persiste únicamente con `COMMIT`. Un propietario o administrador privilegiado puede alterar objetos. Para auditoría externa inalterable haría falta un almacenamiento con controles independientes.

## Reportes y rendimiento

Los reportes agrupan las citas por fecha, sede, profesional y especialidad histórica. Programadas representa las citas pendientes de atención. La tasa divide las canceladas por todas las citas del mismo periodo, sede, especialidad y profesional. El estado filtra los recuentos y el listado. Las altas usan la fecha de registro y muestran por separado las fichas anteriores sin fecha. Los indicadores de pacientes se filtran por sede y los de médicos activos por sede, especialidad y profesional. La actividad se agrupa por entidad y operación sin incluir datos personales, diagnósticos ni textos libres. Inicio consulta la próxima cita programada desde la hora de Lima, con alcance de sede para recepción y de profesional para medicina. El listado diario conserva su propio límite.

La medición usó PostgreSQL 18.6 local, `shared_buffers=128MB`, `work_mem=4MB`, páginas de 8192 bytes y volúmenes sintéticos de 1 000, 10 000 y 50 000 registros añadidos más la semilla académica. Se ejecutó `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` con un calentamiento y siete muestras por condición. Se comparó el esquema previo con el mismo conjunto de datos y dos tipos de índices candidatos.

| Consulta | Mediana antes (ms), 50 000 | Mediana después (ms), 50 000 |
|---|---:|---:|
| Búsqueda por nombre | 14.106 | 0.762 |
| Citas de sede y médico | 0.043 | 0.043 |
| Disponibilidad | 0.420 | 0.477 |
| Reconstrucción de pacientes | 0.060 | 0.068 |
| Consolidación de citas | 0.075 | 0.110 |
| Historial | 0.026 | 0.031 |
| Reporte por periodo | 0.165 | 0.178 |
| Actividad por sede | 0.040 | 0.052 |

La búsqueda pasó de una mediana de 3.479 ms a 0.250 ms con 10 000 filas. Con 1 000 filas el plan siguió prefiriendo un escaneo secuencial. Se adoptó el GIN de trigramas sobre nombre completo. Los índices compuestos candidatos para agenda no se incorporaron porque su efecto fue pequeño o nulo en las mediciones. El archivo [EXPLAIN_RESULTADOS.json](EXPLAIN_RESULTADOS.json) incluye planificación, filas estimadas y reales, bloques, nodos e índices por volumen. Las cifras describen la base local de prueba y dependen de la selectividad, caché y distribución de datos.

## Pruebas, publicación y entrega académica

Las pruebas unitarias y de API en memoria conservan los contratos anteriores. La suite PostgreSQL prepara el esquema completo, prueba permisos, sesiones, disponibilidad, concurrencia, correcciones, rollback, auditoría y exportación. La verificación visual se ejecuta en Chrome con el modelo ampliado y una base desechable. Consulte el registro de ejecución en [PLAN_IMPLEMENTACION.md](PLAN_IMPLEMENTACION.md).

### Componentes y archivos de entrega

| Capa | Altas y cambios principales |
|---|---|
| Configuración y seguridad | `.env.example`, `.gitignore`, `src/app.js`, `src/config/clinica.js`, `src/config/database.js`, `src/middlewares/control-acceso.js`, `src/middlewares/permisos.js`, `src/services/credenciales.js` y `scripts/crear-administrador.js`. |
| API | Integración en `src/routes/index.js`. Rutas, controladores, servicios y repositorios de usuarios, profesionales, historial, actividad y reportes, con ajustes en sedes, pacientes, médicos y citas. Los endpoints completos figuran en el [contrato de la API](API_CONTRATO.md). |
| SQL | Migraciones `07` a `14`, `sql/datos/horarios_demo.sql` y `sql/seguridad/permisos_runtime.sql`. Se conservan `v_paciente` y `v_cita`, con seguimiento histórico en esta última. PostgreSQL valida horarios, registra actividad y conserva referencias históricas mediante funciones y triggers. |
| Interfaz | `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/js/gestion.js` y los módulos `usuarios.js`, `profesionales.js`, `historial.js`, `agenda.js`, `reportes.js` y `actividad.js`. Los formularios y la navegación se integran con los módulos existentes. |
| Calidad y evidencia | `tests/postgres/nexo.test.js`, `tests/e2e/neon.e2e.test.js`, `.github/workflows/pruebas.yml`, `scripts/benchmark-postgres.js`, `docs/EXPLAIN_RESULTADOS.json`, `README.md`, `tests/README.md` y las guías de `docs/`. |

- **Inicio y migración.** La activación autorizada en Neon aplicó las migraciones 07–12. Se respaldó la base y se comprobó que se conservaron las 31 fichas y 46 citas existentes. La aplicación local usa un rol de conexión limitado. El procedimiento para otras instalaciones está en [POSTGRES_MIGRACIONES.md](POSTGRES_MIGRACIONES.md).
- **Presentación.** Utilice la [guía de demostración](DEMOSTRACION_NEXO.md).
- **Estado Git.** El trabajo permanece local en `feature/codex-mejoras`. Los cambios iniciales de la rama se conservaron.
- **Propuesta de commits.** Separar modelo e identidad, profesionales y agenda, historia y auditoría, reportes e índices, y finalmente documentación y pruebas. Esta organización describe una secuencia propuesta.

## Lista de aceptación

- [x] Backend por capas y modelo aditivo sobre PostgreSQL.
- [x] Permisos efectivos y separación de datos administrativos y clínicos.
- [x] Profesionales, especialidades, horarios y agenda conectados.
- [x] Atenciones relacionadas, correcciones trazables y auditoría.
- [x] Reportes agregados y mediciones reales de rendimiento en entorno aislado.
- [x] Documentación de despliegue, protección de credenciales y guía de demostración.
- [x] Migraciones 07–12 verificadas por catálogo y 13–14 aplicadas con autorización y respaldo. Neon conserva ocho cuentas activas y los nueve profesionales ficticios cuentan con horarios de ejemplo.
