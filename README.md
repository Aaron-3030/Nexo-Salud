# Nexo Salud · Gestión clínica multisede

Proyecto de Base de Datos II para coordinar pacientes, citas y atención en Ica, Lima y Arequipa. La aplicación usa Node.js, Express y PostgreSQL en Neon. Su interfaz web usa HTML, CSS y JavaScript.

## Escenario A · Ejecutar Nexo Salud con Neon

1. Instala Node.js 24 o superior y ejecuta `npm ci`.
2. Crea `.env` a partir de `.env.example` y configura `DATABASE_URL` con el acceso a Neon que te entregó el responsable de la base. Usa el rol de conexión de la aplicación.
3. Si la base ya está preparada, ejecuta `node scripts/migraciones.js --status` para verificar las migraciones 07–14. Si partes de una base vacía, sigue la [guía de instalación y migraciones](docs/POSTGRES_MIGRACIONES.md).
4. Ejecuta `npm start` y abre [Nexo Salud](http://localhost:3000). Ingresa con una cuenta persistente. Para crear el primer administrador, consulta la guía de instalación.

La aplicación se conecta a la base configurada en `DATABASE_URL`. Con acceso autorizado a Neon puedes ejecutarla desde este equipo sin instalar PostgreSQL local. Para la sustentación, el responsable entrega las cuentas académicas por un canal privado.

## Qué puede hacer cada rol

| Rol | Tareas |
|---|---|
| Administración | Gestiona cuentas, profesionales, especialidades, horarios y sedes. Consulta reportes y registro de actividad. |
| Recepción | Registra pacientes y gestiona las citas de su sede. Consulta el calendario y horas libres. |
| Medicina | Consulta su propia agenda y documenta o corrige sus atenciones. |
| Supervisión | Consulta reportes, indicadores y registro de actividad. |

El inicio muestra datos del ámbito autorizado de cada cuenta. La configuración de profesionales y los reportes administrativos usan agregados y metadatos autorizados. El contenido del historial clínico queda reservado al profesional responsable.

Para probar el autocompletado académico, configura `NEXO_DNI_DEMO=true` y reinicia el servidor. En **Recepción → Pacientes → Registrar paciente**, escribe `00000000`. Se sugieren nombres ficticios y puedes completar manualmente los demás datos. La consulta se resuelve dentro de Nexo Salud. El servicio oficial de verificación por web service requiere convenio y tiene un costo por consulta. [Servicio de RENIEC](https://www.gob.pe/13549).

## Escenario B · Reproducir el esquema y las pruebas

| Comando | Destino |
|---|---|
| `npm run test:todo` | Servicios aislados, API en memoria, frontend y SQL auxiliar sobre SQLite |
| `npm run test:postgres` | Base temporal en PostgreSQL local indicada por `TEST_DATABASE_URL` |
| `npm run test:e2e` | Cuatro roles y contrato académico por HTTP sobre PostgreSQL local |
| `npm run test:entrega` | Todas las suites. Requiere `TEST_DATABASE_URL` con una instancia local descartable |

Instala PostgreSQL 18 para el escenario auxiliar y crea un rol local que pueda crear bases de pruebas. Usa `TEST_DATABASE_URL` para esa conexión. Las suites crean bases aleatorias, reproducen el esquema con los mismos scripts y las retiran al terminar. SQLite viene con Node.js y cubre restricciones y consultas auxiliares. La verificación de triggers, funciones y concurrencia se ejecuta con PostgreSQL real. Consulta la [guía de instalación](docs/POSTGRES_MIGRACIONES.md) y el [manual de pruebas](tests/README.md).

Para empaquetar la entrega desde el repositorio en Windows, ejecuta `./scripts/empacar-entrega.ps1 -Destino "$env:USERPROFILE/Downloads/Nexo-Salud-Final.zip"`. Usa una carpeta fuera del proyecto y un nombre disponible. El script verifica el contenido frente a su lista de archivos permitidos.

## Documentación

- [Informe académico principal](docs/INFORME_AMPLIACION.md). Arquitectura, modelo, diccionario de datos, permisos, normalización, fragmentación, transacciones y auditoría.
- [Instalación, respaldo y recuperación](docs/POSTGRES_MIGRACIONES.md). Orden de scripts, verificación, cuentas, horarios y ensayo de restauración.
- [Inventario de Neon](docs/INVENTARIO_NEON.md). Objetos comprobados en modo de solo lectura y diferencias entre entornos.
- [Contrato de la API](docs/API_CONTRATO.md) y [planes de ejecución medidos](docs/EXPLAIN_RESULTADOS.json).
- [Demostración para cinco integrantes](docs/DEMOSTRACION_NEXO.md) y [seguimiento de implementación](docs/PLAN_IMPLEMENTACION.md).
- [Índice de capturas reales](docs/capturas/INSTRUCCIONES_CAPTURAS.md), tomadas en el entorno local ficticio.
- [Informe estructurado anterior](docs/INFORME_FINAL_ESTRUCTURADO.md), conservado como referencia histórica.

Los tres fragmentos de citas y los dos de pacientes residen dentro de una sola instancia PostgreSQL. Las vistas `v_cita` y `v_paciente` reconstruyen los datos mediante `UNION ALL` y `JOIN` respectivamente. La demostración académica de transacciones se reserva para una base aislada.
