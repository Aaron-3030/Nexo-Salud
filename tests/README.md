# Pruebas automáticas de Nexo Salud

Las suites usan `node:test` con **Node.js 24 o superior**. GitHub Actions usa Node.js 24 y PostgreSQL 18 para las suites que requieren el motor real.

| Comando | Qué prueba | ¿Necesita internet / Neon? |
|---|---|---|
| `npm test` | **Unitarias + API + frontend** | No |
| `npm run test:sql` | SQL auxiliar de repositorios y servicios sobre SQLite en memoria | No |
| `npm run test:todo` | Todo lo anterior | No |
| `npm run test:postgres` | Integración del modelo ampliado con PostgreSQL real | No. Requiere una instancia local aislada indicada por `TEST_DATABASE_URL` |
| `npm run test:e2e` | Extremo a extremo de los cuatro roles y del contrato histórico | No. Requiere PostgreSQL local mediante `TEST_DATABASE_URL` |
| `npm run test:entrega` | Todas las suites anteriores en una sola ejecución | No. Requiere PostgreSQL local mediante `TEST_DATABASE_URL` |

Si una prueba falla, el comando termina con código distinto de cero.

## Qué cubre cada nivel

- **`tests/unit/`** · Piezas aisladas: validadores de entrada, reglas de negocio de las citas (transiciones de estado, fechas), traducción de
  errores de PostgreSQL a respuestas HTTP (23505, 23503, 22001, 503...), caché de sedes y el SQL que generan los repositorios.
- **`tests/api/`** · La aplicación real (rutas, validadores, servicios, manejador de errores) con credenciales temporales y una base de datos **en memoria**
  que respeta las mismas restricciones que `sql/03_fragmentos.sql`: contrato de la API, vistas pública/completa de pacientes,
  permisos de consulta y operación, filtros y paginación, reglas de negocio, atomicidad al registrar un paciente con DNI duplicado, cabeceras de seguridad y verificación
  en vivo. También comprueba que `docs/API_CONTRATO.md` coincide con las rutas registradas.
- **`tests/frontend/`** · `api.js`, `ui.js` y `sedes.js` cargados en un entorno aislado: escape de HTML, fechas, insignias, cliente HTTP
  (tiempo máximo, errores, unión de consultas simultáneas) y una revisión estática que impide que vuelvan los `onclick`, el `innerHTML`
  con datos o los scripts en línea.
- **`tests/sql/`** · El SQL de verdad (JOIN entre fragmentos, `UNION ALL`, clave foránea compuesta médico-sede, índice único parcial,
  `ON DELETE CASCADE`, `ROLLBACK`). SQLite no es PostgreSQL: lo específico de PostgreSQL se confirma en el nivel siguiente.
- **`tests/postgres/`** · Crea una base temporal con datos ficticios y aplica todas las migraciones. Comprueba acceso por rol y sede, restricciones de horarios, concurrencia, historial, auditoría, reportes y sesiones. Requiere permiso para crear bases en la instancia de pruebas.
- **`tests/e2e/`** · Comprueba por HTTP la fragmentación, la reversión y el contrato histórico sobre el esquema migrado. Usa un doble de acceso exclusivamente dentro de la suite.

## Pruebas de extremo a extremo (`npm run test:e2e`)

1. Configure `TEST_DATABASE_URL` en el entorno del comando. Use PostgreSQL en `127.0.0.1`, `localhost` o `[::1]`, una URL sin parámetros y un rol con permiso para crear bases temporales. El comando falla si falta la configuración o el destino es remoto.
2. Cada suite crea y retira una base de nombre aleatorio. Aplica `01`, `02`, `03`, `06` y las migraciones 07–14. La suite histórica inyecta su doble de acceso desde `tests/helpers/acceso-historico.js`. La suite moderna genera cuentas persistentes de prueba.
3. La suite moderna valida que administración crea usuarios y horarios, recepción registra y reprograma una cita, medicina conserva su especialidad al registrar la atención y supervisión ve reportes y auditoría. Incluye bloqueos entre sedes, reasignación de especialidad y próxima cita más allá del límite diario. `DATABASE_URL` queda reservado para la aplicación.

Para validar la entrega ejecute `npm run test:entrega` y revise que no se hayan omitido casos.

## Estructura

```
tests/
├── ejecutar.js            Ejecutor (busca *.test.js por carpeta y falla si alguna prueba falla)
├── helpers/               Base en memoria, servidor de pruebas, entorno del frontend y SQLite
├── unit/  api/  frontend/  sql/  postgres/  e2e/
└── README.md
```
