# Nexo Salud · Migraciones y puesta en marcha

La aplicación principal usa PostgreSQL en Neon con Node.js 24 o superior. PostgreSQL local se reserva para pruebas aisladas y puede usarse como sandbox de demostración. El [inventario de Neon](INVENTARIO_NEON.md) describe lo que estaba instalado al auditar la base.

| Uso | Archivos |
|---|---|
| Esquema inicial y reconstrucción académica en base vacía | `sql/01_esquema_origen.sql`, `sql/03_fragmentos.sql` |
| Datos ficticios | `sql/02_datos_prueba.sql`, `sql/datos/horarios_demo.sql`, `scripts/preparar-demo.js` |
| Verificación y transacciones | `sql/04_verificacion.sql`, `sql/05_transacciones.sql` |
| Optimizaciones auxiliares del entorno local | `sql/06_optimizaciones.sql` |
| Migraciones incrementales y registro | `sql/migraciones/`, `scripts/migraciones.js` |
| Permisos y medición | `sql/seguridad/permisos_runtime.sql`, `scripts/benchmark-postgres.js` |

## Preparar una base de demostración

1. Cree una base vacía dedicada a pruebas. Configure `PGHOST`, `PGPORT`, `PGDATABASE` y `PGUSER` para ese destino. Use la solicitud interactiva de contraseña de `psql` o el mecanismo seguro de su instalación.
2. En una base vacía, ejecute los cuatro comandos de preparación. Los scripts `01` y `03` reconstruyen objetos y están reservados para bases descartables.

```text
psql -X -v ON_ERROR_STOP=1 -f sql/01_esquema_origen.sql
psql -X -v ON_ERROR_STOP=1 -f sql/02_datos_prueba.sql
psql -X -v ON_ERROR_STOP=1 -f sql/03_fragmentos.sql
psql -X -v ON_ERROR_STOP=1 -f sql/06_optimizaciones.sql
```

## Aplicar el modelo ampliado

Para una base ya existente, parta de un respaldo verificado. Las migraciones se aplican una vez, en orden y con el propietario del esquema. El propietario necesita acceso a `btree_gist` y `pg_trgm`. Los índices y restricciones pueden bloquear escrituras mientras se crean.

El ejecutor `node scripts/migraciones.js --status` usa la conexión de la aplicación para verificar el catálogo sin escribir. Para aplicar en un destino autorizado, suministre la conexión directa del propietario mediante `NEXO_MIGRATION_DATABASE_URL` y ejecute `node scripts/migraciones.js --apply`. El ejecutor aplica la secuencia pendiente en una sola transacción y registra en `nexo_migracion` cada archivo y su SHA-256. Si los objetos ya están presentes, use `--status` y revise el estado. `--adopt-observed` registra la evidencia de catálogo como `verificada`. La marca `ejecutada` se reserva para archivos ejecutados por este mecanismo. La verificación por catálogo comprueba objetos y restricciones representativos. `NEXO_MIGRATION_READER` permite dar al rol de conexión acceso de lectura al registro.

```text
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/07_identidad.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/08_profesionales.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/09_historial.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/10_auditoria.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/11_reportes.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/12_busqueda_pacientes.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/13_especialidad_normalizada.sql
psql -X -v ON_ERROR_STOP=1 -f sql/migraciones/14_especialidad_historica.sql
```

Los comandos `psql` anteriores muestran el orden de aplicación para revisión manual. El ejecutor con seguimiento es la ruta recomendada de una instalación nueva.

Las citas antiguas, pacientes y especialidades se conservan. Las citas históricas no reciben una duración inventada y las altas de pacientes anteriores a la migración conservan fecha desconocida. Los médicos importados necesitan horarios para nuevas reservas. En una base descartable con la semilla del curso, ejecute `psql -X -v ON_ERROR_STOP=1 -f sql/datos/horarios_demo.sql`.

Instale las dependencias con `npm ci`, configure `DATABASE_URL` para el destino elegido y cree la primera cuenta de administración mediante `scripts/crear-administrador.js`. La contraseña se recibe por entrada estándar. Ejemplo en PowerShell 7:

```powershell
$claveInicial = Read-Host 'Contraseña inicial (mínimo 12 caracteres)' -MaskInput
$claveInicial | node scripts/crear-administrador.js administrador 'Administración Nexo Salud'
Remove-Variable claveInicial
```

Separe la conexión de migración de la conexión de la aplicación. Un propietario puede asignar permisos al rol de ejecución mediante `psql -X -v ON_ERROR_STOP=1 -v rol_nexo=rol_runtime -f sql/seguridad/permisos_runtime.sql`. Configure `DATABASE_URL` con ese rol, ejecute `npm start` y abra `http://localhost:3000`. En un despliegue use HTTPS y `NODE_ENV=production` para que la cookie solo se envíe por un canal seguro.

El arranque usa cuentas persistentes. Las pruebas del contrato histórico usan una simulación propia de autenticación en bases descartables. Las cuentas fijas y su configuración anterior quedaron fuera del servidor.

### Actualizar desde 07–12

1. Compruebe catálogo y registro con `node scripts/migraciones.js --status`. Verifique que todos los profesionales tengan una referencia válida y que el texto anterior coincida con el catálogo. Si existe una diferencia, confirme el dato correcto y reconcilie la fila antes de volver a intentar. La migración detiene el cambio si encuentra divergencias o dependencias externas.
2. Genere y valide un respaldo completo. Pruebe la recuperación en una base descartable. Coordine una ventana breve, ya que las dos migraciones toman bloqueos de esquema. Use la versión de la aplicación compatible con la transición.
3. Con el destino y el rol propietario autorizados mediante `NEXO_MIGRATION_DATABASE_URL`, ejecute `node scripts/migraciones.js --apply`. El archivo 13 valida la clave foránea y retira el texto duplicado mediante `RESTRICT`. El 14 agrega las referencias históricas y actualiza `v_cita`, conservando las columnas anteriores. El ejecutor registra ambas en la misma transacción.
4. Compruebe el estado de migraciones, los conteos de fichas y citas, el acceso del rol de la aplicación y el funcionamiento de profesionales y reportes. Los registros anteriores sin evidencia quedan con referencia histórica nula.

## Cuentas y horarios para la exposición

1. Ejecute `node scripts/preparar-demo.js` para revisar las cuentas y horarios sugeridos sin escribir. El plan reutiliza las cuentas activas que ya cubren el rol y la sede. Para medicina vincula a un profesional activo de la sede.
2. Para aplicar en una base de demostración autorizada, abra una sesión de terminal privada y defina `NEXO_DEMO_DATABASE_URL` para ese destino. Use `node scripts/preparar-demo.js --apply --cuentas` y defina antes `NEXO_DEMO_CREDENCIALES` con la ruta absoluta de un archivo nuevo y privado fuera del proyecto. Cada cuenta nueva obtiene una contraseña distinta.
3. Use `node scripts/preparar-demo.js --horarios-completos` para revisar qué profesionales activos necesitan horarios. Con autorización, añada `--apply --horarios`. El plan lee sedes y profesionales del catálogo, conserva los bloques existentes y advierte si una cita futura quedaría sin cobertura. Sin `--horarios-completos`, prepara únicamente el profesional de demostración seleccionado por sede.

La demostración de curso también puede usar `sql/datos/horarios_demo.sql` al sembrar una base local desde cero. El procedimiento anterior sirve para preparar una base que ya contiene registros.

## Respaldo y recuperación

### Generar y verificar una copia

1. Instale `pg_dump` y `pg_restore` de una versión compatible con el servidor. Configure `PGHOST`, `PGPORT`, `PGDATABASE` y `PGUSER` para el origen, con un rol autorizado a leer la base completa. Para Neon, use el endpoint directo, `PGSSLMODE=verify-full` y una raíz de confianza configurada. Entregue la contraseña mediante el archivo privado de libpq (`PGPASSFILE`) o el gestor de secretos del entorno.
2. Elija una carpeta existente, cifrada y restringida al personal responsable, fuera del repositorio y de carpetas compartidas sin control. El archivo comprimido de PostgreSQL contiene fichas, atenciones y datos de acceso de la aplicación. Requiere protección durante el almacenamiento y la transferencia.
3. En PowerShell, ejecute el comando con la carpeta privada elegida. Si las utilidades no están en `PATH`, indique su carpeta `bin` con `-Herramientas`.

```powershell
./scripts/respaldar-postgres.ps1 -Destino 'E:\Respaldos privados de Nexo Salud'
```

El script genera un volcado consistente, lee su catálogo y comprueba que todo el archivo se pueda decodificar. Publica el archivo `.dump` únicamente después de esas verificaciones y devuelve tamaño y SHA-256. Registre la fecha y la huella en el control de respaldos. Mantenga una segunda copia cifrada fuera del equipo y defina la frecuencia según cuántos cambios puede asumir perder la clínica. Incluya copias antes de migraciones y ensayos periódicos de recuperación.

### Ensayar una restauración

1. Verifique que la huella de la copia coincida con la registrada mediante `Get-FileHash -Algorithm SHA256`. Configure las variables `PG*` para un servidor aislado de recuperación. Compruebe el destino antes de ejecutar ambos comandos. `createdb` debe terminar correctamente antes de lanzar `pg_restore`.

```powershell
createdb -w nexo_recuperacion
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname nexo_recuperacion 'E:\Respaldos privados de Nexo Salud\archivo-verificado.dump'
```

2. Compare conteos de fichas, citas, atenciones y migraciones con el control de la copia. Para validar acceso en una recuperación real, aprovisione por separado los roles PostgreSQL y aplique `sql/seguridad/permisos_runtime.sql` antes de conectar la aplicación. `pg_dump` respalda una base a la vez. Los roles globales y sus credenciales se administran por separado.
3. Si una migración falla, su transacción se revierte. Si ya se confirmó, restaure primero en una base aparte, valide los datos y coordine el cambio de conexión. Conserve una copia del estado posterior si ya hubo escrituras. Los scripts `01`, `02`, `03` y `05` se reservan para entornos descartables.

[Documentación de PostgreSQL sobre pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html) · [Documentación sobre pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html).

## Pruebas y medición

`npm run test:todo` usa datos en memoria y SQLite. `npm run test:postgres` necesita `TEST_DATABASE_URL` apuntando al PostgreSQL local de pruebas, con capacidad de crear bases y el rol temporal de verificación. Crea una base de nombre aleatorio, aplica todos los scripts requeridos y la retira al terminar. El servicio PostgreSQL del flujo de CI sigue esa misma estrategia.

`npm run test:e2e` y `npm run test:entrega` requieren `TEST_DATABASE_URL` local. Incluyen el flujo actual de cuatro roles y la verificación del contrato académico histórico. El benchmark crea una base descartable. Ejecute `node scripts/benchmark-postgres.js docs/EXPLAIN_RESULTADOS.json --consolidacion` para actualizar solo las mediciones de la próxima cita y la clasificación histórica.
