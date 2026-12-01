# Contrato de la API REST · Nexo Salud

El servidor local usa `http://localhost:3000` por defecto. Las rutas de datos están bajo `/api` y responden JSON. Envíe los cuerpos de `POST` y `PUT` como objetos JSON con `Content-Type: application/json`. El límite del cuerpo de la solicitud es 1 MB.

Las respuestas de `/api` y `/health` llevan `Cache-Control: no-store`. La aplicación incluye una `Content-Security-Policy` que solo admite scripts del propio servidor.

La interfaz y la API usan sesiones. Envíe `{ usuario, clave }` a `POST /api/acceso/iniciar` y conserve la cookie `clinica_sesion` para las siguientes peticiones. La sesión dura hasta ocho horas. `POST /api/acceso/cerrar` invalida la sesión en el servidor y elimina la cookie. Las cuentas son persistentes y la autorización se aplica por rol, sede y profesional. `GET /health` se mantiene accesible para monitoreo. Los clientes web deben escribir desde el mismo origen de la aplicación.

La API devuelve `fecha_nacimiento` como `AAAA-MM-DD` y `fecha_hora` como `AAAA-MM-DD HH:MM:SS`. La fecha y hora de una cita representan la hora local de Lima y se devuelven sin un desplazamiento de zona horaria.

---

## 1. Endpoints

| Método y ruta | Parámetros | Respuesta correcta |
|---|---|---|
| `GET /health` | – | `200` (BD conectada) o `503` (BD sin respuesta) |
| `GET /api/acceso` | – | `200` `{ rol, demo_rollback }` y `demo_dni` para cuentas persistentes |
| `POST /api/acceso/iniciar` | cuerpo JSON `{ usuario, clave }` | `200` `{ rol }` con cookie de sesión · `401` si las credenciales son incorrectas |
| `POST /api/acceso/cerrar` | cuerpo JSON `{}` | `200` `{ ok: true }` y elimina la cookie |
| `GET /api/sedes` | – | `200` arreglo de sedes |
| `GET /api/sedes/:id` | – | `200` sede · `404` |
| `GET /api/medicos` | `?sede=ID` (opcional) | `200` arreglo de médicos |
| `GET /api/medicos/sede/:sedeId` | – | `200` arreglo de médicos · `404` sede inexistente |
| `GET /api/medicos/detalle/:id` | – | `200` médico · `404` |
| `GET /api/pacientes` | `vista`, `q`, `limit`, `despues_de` (opcionales) | `200` arreglo de pacientes |
| `GET /api/pacientes/:id` | `?vista=publica\|completa` (opcional) | `200` paciente · `404` |
| `POST /api/pacientes` | cuerpo JSON (sección 3) | `201` `{ id_paciente }` |
| `POST /api/pacientes/consultar-dni` | `{ dni }` como texto de 8 dígitos | Recepción con `NEXO_DNI_DEMO=true`. `200` `{ sugerencia }`, con `nombres` y `apellidos` ficticios para `00000000`, o `null` para otros DNI. `400` si el formato es inválido y `404` si la función está desactivada |
| `PUT /api/pacientes/:id` | cuerpo JSON parcial. Recepción conserva el DNI existente | `200` `{ ok, mensaje }` · `404` |
| `DELETE /api/pacientes/:id` | – | `403` en la aplicación principal. Contrato cubierto en pruebas aisladas |
| `GET /api/citas` | `id_sede`, `estado`, `limit`, `antes_de` (opcionales) | `200` arreglo de citas |
| `GET /api/citas/:id` | – | `200` cita · `404` |
| `POST /api/citas` | cuerpo JSON (sección 3) | `201` `{ id_cita, fragmento, estado, mensaje }` |
| `PUT /api/citas/:id` | cuerpo JSON parcial | `200` `{ ok, fragmento, estado, cambios, mensaje }` · `404` · `409` |
| `DELETE /api/citas/:id` | – | `403` en la aplicación principal. Use cancelación con `PUT` |
| `GET /api/distribucion` | `?formato=analytics` (opcional) | `200` arreglo `[{ tabla, filas }]`, o el resumen analítico |
| `GET /api/distribucion/verificacion` | – | `200` verificación en vivo de la fragmentación |
| `POST /api/distribucion/simulacion-rollback` | cuerpo JSON `{}` | `200` `{ revertida, codigo_pg, registros_restantes }` · `403` si está desactivada o requiere operación |

### Rutas de administración y atención

Las cuentas persistentes reciben `cuenta` y `permisos` en `GET /api/acceso`. Los listados paginados de administración y supervisión devuelven `{ filas, siguiente }`. El parámetro `desde` acepta el identificador devuelto en `siguiente`.

| Método y ruta | Parámetros | Permiso y respuesta |
|---|---|---|
| `PUT /api/sedes/:id` | `nombre`, `region` | Administración, sede actualizada |
| `GET /api/usuarios` | `q`, `rol`, `activo`, `desde` | Administración, página de cuentas |
| `POST /api/usuarios` | `usuario`, `nombre`, `clave`, `rol`, `id_sede` e `id_medico` según rol | Administración, `201` |
| `PUT /api/usuarios/:id` | `nombre`, `rol`, `activo`, asignaciones | Administración, invalida sesiones de la cuenta |
| `PUT /api/usuarios/:id/clave` | `nueva` | Administración, invalida sesiones |
| `PUT /api/usuarios/mi-clave` | `actual`, `nueva` | Titular de la cuenta, invalida sesiones |
| `GET /api/profesionales` | `q`, `sede`, `especialidad`, `activo`, `desde` | Administración, página de profesionales |
| `POST /api/profesionales` | nombres, apellidos, DNI de 8 dígitos como texto, sede, especialidad y contacto opcional | Administración, `201` |
| `PUT /api/profesionales/:id` | datos del profesional y estado | Administración |
| `GET /api/profesionales/:id/horarios` | — | Administración, horarios |
| `POST /api/profesionales/:id/horarios` | `dia` ISO, `inicio_min`, `fin_min`, `intervalo_min`, `activo` | Administración, `201` |
| `PUT /api/profesionales/:id/horarios/:horario` | mismos campos | Administración |
| `GET /api/profesionales/:id/citas` | — | Administración, fecha y estado de las últimas 25 citas |
| `GET /api/profesionales/:id/disponibilidad` | `fecha` | Agenda con alcance de cuenta o administración, horas libres |
| `GET /api/especialidades` | — | Catálogo de especialidades |
| `POST /api/especialidades` | `nombre`, `activa` | Administración, `201` |
| `PUT /api/especialidades/:id` | `nombre`, `activa` | Administración |
| `GET /api/historial/pacientes` | `q` opcional | Médico, pacientes de su agenda |
| `GET /api/historial` | `paciente`, `inicio`, `fin`, `sede`, `medico`, `desde` | Médico, página de atenciones propias. Los filtros de sede y médico son opcionales y deben coincidir con la cuenta |
| `GET /api/historial/:id` | — | Médico responsable, atención y trazabilidad de correcciones |
| `POST /api/historial` | `id_cita`, `id_paciente`, `diagnostico` y campos clínicos opcionales | Médico responsable, `201` |
| `PUT /api/historial/:id` | campos clínicos, `version`, `justificacion` | Médico responsable, nueva revisión |
| `GET /api/actividad` | `usuario`, `sede`, `operacion`, `inicio`, `fin`, `desde` | Administración o supervisión, página |
| `GET /api/actividad/:id` | — | Administración o supervisión, detalle |
| `GET /api/actividad/responsables` | — | Administración o supervisión, responsables |
| `GET /api/agenda` | `inicio`, `fin`, `sede`, `medico`, `especialidad`, `estado` | Agenda propia o de sede, hasta 42 días. Para el médico, cada cita indica `id_atencion` si ya existe una atención |
| `GET /api/reportes/resumen` | — | Inicio por rol. Recepción y medicina reciben `agenda` del día y `proxima_cita` como una consulta independiente, o `null`. Administración y supervisión reciben comparativos agregados y actividad autorizada |
| `GET /api/reportes` | `inicio`, `fin`, `sede`, `especialidad`, `medico`, `estado` | Administración o supervisión, agregados |
| `GET /api/reportes/csv` | filtros del reporte y `tipo` | Administración o supervisión, archivo CSV agregado |

### Parámetros de consulta

- **Médicos.** `sede` filtra el listado por una sede existente. Una sede inexistente indicada en la consulta devuelve `400`. Si se solicita mediante la ruta `/api/medicos/sede/:sedeId`, un ID válido sin sede asociada devuelve `404`.
- **Citas.** `id_sede` consulta el fragmento de una sede. `estado` admite `PROGRAMADA`, `ATENDIDA` y `CANCELADA` sin distinguir mayúsculas. El listado ordena por `fecha_hora` descendente y usa `id_cita` descendente para desempatar.
- **Pacientes.** `vista=publica` es el valor predeterminado para listado y detalle. `vista=completa` incluye DNI y contacto con una cuenta de Recepción de la sede asignada. Los datos de grupo sanguíneo y alergias quedan fuera de esa ficha administrativa. Los alias `solo=publico` y `tipo=publico` se aceptan por compatibilidad. Si se envía `vista`, su valor tiene prioridad. El filtro `q` busca coincidencias parciales en nombres y apellidos, y también en el DNI cuando se usa `vista=completa`. Admite hasta 161 caracteres.
- **Distribución.** El valor exacto `formato=analytics` devuelve el resumen analítico. En los demás casos se devuelve el arreglo de conteos por fragmento.

Los filtros de médicos, citas y pacientes deben enviarse una sola vez y como texto. Un valor vacío equivale a omitir el parámetro. Los valores repetidos o inválidos devuelven `400`. Los parámetros desconocidos se ignoran.

### Paginación

Los listados conservan el formato de arreglo. `limit` acepta enteros de 1 a 1000. Si se omite, el listado devuelve todas las coincidencias. Para avanzar de página, conserve los filtros y envíe `limit` junto con el cursor del último registro mostrado.

| Listado | Cursor para continuar |
|---|---|
| Pacientes | `despues_de` con el `id_paciente` de la última fila. El listado ordena por ID ascendente. |
| Citas | `antes_de` con la pareja `fecha_hora\|id_cita` de la última fila. Codifique el valor completo en la URL, incluyendo el espacio y la barra vertical. |

### Ejemplos de consulta

En Bash, lea la contraseña sin mostrarla y utilice un archivo temporal para la cookie.

```bash
curl -i "http://localhost:3000/health"
sesion="$(mktemp)"
trap 'rm -f -- "$sesion"' EXIT
read -rs -p 'Contraseña de recepción: ' clave
printf '\n'
printf '%s' "$clave" | node -e 'const clave = require("node:fs").readFileSync(0, "utf8"); process.stdout.write(JSON.stringify({ usuario: "recepcion.ica", clave }));' |
  curl --cookie-jar "$sesion" --header "Content-Type: application/json" --data-binary @- "http://localhost:3000/api/acceso/iniciar"
unset clave

curl --cookie "$sesion" "http://localhost:3000/api/medicos?sede=1"
curl --cookie "$sesion" --get --data-urlencode "q=Ana" --data-urlencode "limit=25" "http://localhost:3000/api/pacientes"
curl --cookie "$sesion" "http://localhost:3000/api/citas?id_sede=1&estado=PROGRAMADA&limit=10"
curl --cookie "$sesion" --header "Content-Type: application/json" --data '{}' "http://localhost:3000/api/acceso/cerrar"
```

---

## 2. Forma de los objetos devueltos

**Estado del servicio** · `{ status, base_de_datos, latencia_bd_ms, timestamp, servicio }`.
Con HTTP `200`, los valores son `OK` y `conectada`. Con HTTP `503`, son `DEGRADADO` y `sin conexión`.
El servicio espera hasta 3 segundos por la consulta de salud. `timestamp` es una fecha ISO en UTC y `servicio` vale `Nexo Salud API`.

**Acceso** · `rol` indica la cuenta autenticada. `demo_rollback` indica si esa cuenta puede ejecutar la demostración en el entorno actual.

**Sede** · `{ id_sede, nombre, region }`

**Médico (lista)** · `{ id_medico, nombre, especialidad, id_sede, sede_nombre }`
**Médico (detalle)** · lo anterior más `nombres` y `apellidos`. `nombre` es «nombres apellidos» ya unidos.

**Paciente, vista `publica`**
`{ id_paciente, nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro, sede_nombre }`

**Paciente, vista `completa`** · lo anterior más
`{ dni, telefono, correo, direccion, grupo_sanguineo, alergias }` (los opcionales pueden ser `null`)

**Cita**
`{ fragmento, id_cita, id_sede, sede_nombre, id_paciente, id_medico, paciente, medico, fecha_hora, motivo, estado }`
donde `paciente` y `medico` son el nombre completo ya unido, y `fragmento` es `cita_ica`, `cita_lima` o `cita_arequipa`.

**Distribución, formato `analytics`**
```
{ raw: [{ tabla, filas }],
  totales: { pacientes, citas, paridad_vertical_exacta, publicos_sin_sensible, sensibles_sin_publico },
  citas_por_sede: {
    ica: { filas, porcentaje },
    lima: { filas, porcentaje },
    arequipa: { filas, porcentaje }
  } }
```
`paridad_vertical_exacta` comprueba si ambos fragmentos verticales contienen los mismos identificadores de pacientes.

**Verificación en vivo** (`/api/distribucion/verificacion`, solo lectura)
```
{ generado_en,
  horizontal: { fragmentos: [{ tabla, id_sede, filas, fuera_de_criterio }],
                suma_fragmentos, total_vista, ids_duplicados, filas_fuera_de_criterio,
                completo, disjunto },
  vertical:   { publico, sensible, reconstruidos, publicos_sin_sensible, sensibles_sin_publico, paridad_exacta },
  consistente }
```
La verificación en vivo consulta los fragmentos actuales en una sola sentencia para comparar conteos de la misma instantánea. El script `sql/04_verificacion.sql` compara los fragmentos con las tablas de origen y se usa al preparar la base de demostración.

**Demostración de rollback** · Requiere `CLINICA_DEMO_ROLLBACK=true` y una cuenta administradora en una base de demostración. La prueba usa dos registros ficticios con el mismo DNI dentro de una transacción. Si verifica la reversión, devuelve `{ "revertida": true, "codigo_pg": "23505", "registros_restantes": 0 }`. PostgreSQL puede avanzar la secuencia de IDs durante la demostración.

---

## 3. Campos de entrada y reglas de validación

Los identificadores de ruta y los enviados en el cuerpo deben ser enteros entre 1 y 2147483647. El cuerpo admite números o cadenas de dígitos para esos campos. Los valores de `sexo`, `grupo_sanguineo` y `estado` se normalizan a mayúsculas.

**Paciente** (`POST` exige los marcados *; `PUT` acepta cualquier subconjunto)

| Campo | Regla |
|---|---|
| `nombres`*, `apellidos`* | Hasta 80 caracteres. Empiezan con una letra y admiten letras con tildes, espacios, apóstrofe, punto y guion |
| `fecha_nacimiento`* | `AAAA-MM-DD`, fecha real, no futura, no anterior a 1900 |
| `sexo`* | `M` o `F` |
| `id_sede_registro`* | Id de una sede existente |
| `dni`* | Cadena de exactamente 8 dígitos, única |
| `telefono` | 6 a 15 caracteres: dígitos, espacios y `+ ( ) -` |
| `correo` | Formato de correo, hasta 100 caracteres |
| `direccion` | Hasta 150 caracteres |
| `grupo_sanguineo` | `O+ O- A+ A- B+ B- AB+ AB-` |
| `alergias` | Hasta 500 caracteres |

En un `PUT`, un campo ausente conserva su valor. Enviar un campo opcional vacío o con `null` guarda `NULL`. Los campos obligatorios deben tener un valor válido si se incluyen.

**Cita** (`POST` exige los marcados *)

| Campo | Regla |
|---|---|
| `id_paciente`*, `id_medico`* | Ids existentes. El médico debe pertenecer a la sede de la cita |
| `id_sede`* | Sede con un fragmento configurado. En un `PUT` puede omitirse o repetir la sede actual |
| `fecha_hora`* | Fecha real entre 2000 y 2100. Admite `AAAA-MM-DD HH:MM[:SS]` o separador `T`. Si se omiten los segundos, se usan `00` |
| `motivo`* | Hasta 150 caracteres |
| `estado` | `PROGRAMADA`, `ATENDIDA` o `CANCELADA`. En `POST`, se usa `PROGRAMADA` si se omite o llega vacío. En `PUT`, omitirlo conserva el estado y enviarlo vacío devuelve `400` |

El `PUT` de citas aplica los campos enviados que cambian de valor. Si la solicitud es válida y carece de cambios, responde `200` con `cambios: []`.

### Reglas de negocio de las citas
1. Al crear una cita `PROGRAMADA`, cambiar su fecha o reprogramar una cita cancelada, la fecha resultante debe ser igual o posterior a la hora actual de Lima. Las citas `ATENDIDA` y `CANCELADA` pueden registrarse con una fecha pasada.
2. Una cita `PROGRAMADA` puede pasar a `ATENDIDA` o `CANCELADA`. Una cita `CANCELADA` puede volver a `PROGRAMADA`. El estado `ATENDIDA` es definitivo.
3. Una cita `ATENDIDA` no se modifica. Una `CANCELADA` solo se modifica si en la misma petición pasa a `PROGRAMADA`.
4. Fecha, médico y paciente solo cambian mientras la cita queda `PROGRAMADA`. El motivo sí puede anotarse al atender o cancelar.
5. Un médico no puede tener dos citas activas (no canceladas) a la misma hora.
6. Un paciente con citas en cualquier sede no se puede eliminar (`409` con el detalle de cuántas y dónde).

---

## 4. Errores

Los errores gestionados bajo `/api` tienen el siguiente formato. `GET /health` puede responder `503` con el objeto de estado descrito en la sección 2.

```json
{ "success": false, "status": "fail", "error": "Mensaje para el usuario" }
```
`status` es `fail` en errores del cliente (4xx) y `error` en errores del servidor (5xx). Según el caso se añaden:
`detalles` (lista de errores de validación), `tipo`, `codigo_pg` (código SQLSTATE de PostgreSQL) y `restriccion` (nombre de la restricción violada).

| Código | Cuándo |
|---|---|
| `400` | JSON mal formado, datos o parámetros inválidos, médico de otra sede o intento de cambiar la sede de una cita |
| `401` | Credenciales incorrectas o sesión ausente, vencida o cerrada |
| `403` | Cuenta sin permisos, escritura web desde otro origen o demostración desactivada |
| `404` | Recurso o ruta inexistente. Al crear o actualizar una cita, también se usa si el paciente o médico indicado no existe |
| `409` | DNI duplicado, horario del médico ocupado, transición no permitida, cita modificada simultáneamente o paciente con citas |
| `413` | Cuerpo de la petición mayor a 1 MB |
| `415` | Escritura con cuerpo distinto de JSON, codificación o conjunto de caracteres incompatible |
| `500` | Error interno inesperado. El servidor registra el estado HTTP y el código del error |
| `503` | Base de datos inaccesible, catálogo de sedes no disponible o acceso sin configurar. La API incluye la cabecera `Retry-After: 5` |
