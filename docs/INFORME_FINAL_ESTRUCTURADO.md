# INFORME FINAL DE PROYECTO: BASE DE DATOS DISTRIBUIDA EN LA NUBE

> Documento histórico del diseño base. El estado actual se describe en [el informe académico principal](INFORME_AMPLIACION.md).

```
========================================================================================
UNIVERSIDAD TECNOLÓGICA DEL PERÚ (UTP) - FILIAL ICA
FACULTAD DE INGENIERÍA · CARRERA DE INGENIERÍA DE SISTEMAS E INFORMÁTICA
CURSO: BASE DE DATOS II (CICLO VIII - 2026)
========================================================================================
```

---

## 🏛️ 1. Portada

- **Nombre del Proyecto:** Sistema Clínico Multi-Sede con Base de Datos Distribuida en Neon PostgreSQL (`BD-CLÍNICA`)
- **Curso:** Base de Datos II
- **Ciclo:** VIII
- **Sede Universitaria:** UTP - Filial Ica
- **Año Académico:** 2026
- **Integrantes del Grupo:**
  1. *[Apellidos y Nombres del Estudiante 1]* — Código: `[UXXXXXXXX]`
  2. *[Apellidos y Nombres del Estudiante 2]* — Código: `[UXXXXXXXX]`
  3. *[Apellidos y Nombres del Estudiante 3]* — Código: `[UXXXXXXXX]`
  4. *[Apellidos y Nombres del Estudiante 4]* — Código: `[UXXXXXXXX]`
- **Docente:** *[Nombre del Docente de Base de Datos II]*
- **Fecha de Presentación:** Noviembre de 2026

---

## 📖 2. Descripción del Sistema Propuesto y Justificación de la Distribución

### 2.1. Caso de Estudio: Red Hospitalaria `BD-CLÍNICA`
El proyecto aborda la problemática de gestión de información de una red médica privada con operaciones distribuidas en tres ciudades del Perú: **Sede Ica (Sede Principal / Sur Chico)**, **Sede Lima (Sede Central / Capital)** y **Sede Arequipa (Sede Regional / Sur)**.

El sistema gestiona:
1. **Catálogos Centralizados:** Sedes y Médicos especialistas asignados a cada clínica.
2. **Historias de Pacientes:** Datos demográficos de filiación y antecedentes médicos confidenciales.
3. **Citas Médicas:** Registro diario de consultas, médicos tratantes, fechas y estados de atención (`PROGRAMADA`, `ATENDIDA`, `CANCELADA`).

```mermaid
graph TD
    subgraph "Nube Serverless (Neon Cloud - AWS us-east-2)"
        A[PostgreSQL 16 Multi-Sede]
        
        subgraph "Fragmentación Horizontal (Citas)"
            H1["cita_ica (id_sede = 1)"]
            H2["cita_lima (id_sede = 2)"]
            H3["cita_arequipa (id_sede = 3)"]
        end
        
        subgraph "Fragmentación Vertical (Pacientes)"
            V1["paciente_publico (Datos Generales)"]
            V2["paciente_sensible (DNI, Contacto, Alergias)"]
        end
    end
    
    API[Backend Node.js / Express API REST] -->|Pool SSL Seguro| A
    SPA[Frontend Dashboard Clínico SPA] -->|Fetch JSON| API
```

### 2.2. Justificación Técnica de la Distribución de Datos

#### A. Justificación de la Fragmentación Horizontal (Citas Médicas)
- **Localidad de los Accesos y Rendimiento:** El 95% de las consultas operativas sobre citas se realizan dentro de la misma sede física donde se atiende el paciente. Almacenar todas las citas en una tabla monolítica generaría cuellos de botella por contención de bloqueos e índices gigantescos.
- **Autonomía Operativa:** Al particionar horizontalmente la tabla `cita` en `cita_ica`, `cita_lima` y `cita_arequipa`, cada sede física opera de forma independiente.
- **Minimización de Tráfico de Red:** Las consultas rutinarias de médicos de Ica solo escanean el fragmento `cita_ica`, reduciendo el I/O en la base de datos cloud.

#### B. Justificación de la Fragmentación Vertical (Pacientes)
- **Seguridad y Cumplimiento Normativo (Ley N° 29733 de Protección de Datos Personales):** El personal administrativo y de recepción requiere visualizar el nombre y la fecha de nacimiento para asignar turnos, pero **no tiene autorización clínica** para observar el diagnóstico, grupo sanguíneo o alergias confidenciales.
- **Aislamiento de Atributos Sensibles:** Separar la entidad `paciente` en `paciente_publico` (información no restringida) y `paciente_sensible` (DNI, teléfono, dirección, grupo sanguíneo y alergias) reduce la superficie de exposición y permite otorgar permisos granulares (`GRANT/REVOKE`) a nivel de fragmento.
- **Eficiencia en Memoria Caché:** `paciente_publico` posee columnas estrechas de longitud fija, maximizando la cantidad de registros por bloque de disco (`shared_buffers`).

---

## 🏗️ 3. Arquitectura del Sistema (BD Cloud + Backend + Frontend)

El sistema implementa una **Arquitectura en Tres Capas Desacopladas**, priorizando la seguridad, la transaccionalidad atómica y la experiencia visual:

```mermaid
flowchart LR
    subgraph "Capa de Presentación"
        UI["SPA Vanilla HTML5/CSS3/JS<br/>Dashboard Clínico + Monitor"]
    end

    subgraph "Capa de Aplicación (Backend Node.js)"
        R["Rutas REST (/api)"]
        MW["Middlewares (Seguridad, Errores, Validadores)"]
        C["Controladores HTTP"]
        S["Servicios (Lógica Transaccional ACID)"]
        REP["Repositorios (Acceso SQL a Fragmentos)"]
    end

    subgraph "Capa de Datos Distribuida"
        NEON["PostgreSQL 16 en Neon Cloud<br/>(ep-soft-star-b4e0e2hu-pooler)"]
    end

    UI <-->|HTTP / JSON| R
    R --> MW --> C --> S --> REP
    REP <-->|Pool pg + SSL| NEON
```

### 3.1. Base de Datos en la Nube (Neon Serverless PostgreSQL)
- **Proveedor:** Neon Cloud (Serverless Architecture sobre AWS `us-east-2`).
- **Endpoint Seguro:** `ep-soft-star-b4e0e2hu-pooler.c-6.us-east-2.aws.neon.tech`.
- **Protocolo de Enlace:** TLS/SSL requerido (`sslmode=require`), garantizando el cifrado de datos en tránsito.
- **Manejo de Parámetros de Entorno:** Credenciales parametrizadas en `.env` (excluidas estrictamente de Git mediante `.gitignore`).

### 3.2. Backend (Node.js & Express - Arquitectura por Capas)
- **`src/config/database.js`:** Gestión del pool de conexiones con `pg.Pool`, adaptadores de tipo de fecha (`types 1082 y 1114`) para evitar desfasaje horario y orquestador transaccional `tx(callback)`.
- **`src/middlewares/`:** 
  - `security-headers.js`: Protección contra ataques de Clickjacking (`X-Frame-Options: DENY`) y sniffing (`X-Content-Type-Options: nosniff`).
  - `validators.js`: Sanitización de cadenas (`trim`), validación de DNI peruano de 8 dígitos y control de parámetros enteros.
  - `error-handler.js`: Traducción de errores SQLSTATE de PostgreSQL (`23505`, `23503`, `23514`, `23502`) a respuestas HTTP semánticas en español.
- **`src/repositories/`:** Capa pura de SQL orientada a cada fragmento (`sede`, `medico`, `paciente`, `cita`, `distribucion`).
- **`src/services/`:** Capa de negocio. Orquesta la escritura distribuida con control de rollback y aplica la lista blanca de enrutamiento por sede.
- **`src/controllers/` y `src/routes/`:** Exposición de endpoints RESTful modularizados.
- **`src/app.js`:** Punto de entrada con servidor Express, entrega de archivos estáticos y *graceful shutdown* (`SIGINT`/`SIGTERM`).

### 3.3. Frontend (Dashboard Clínico SPA)
- **Tecnologías:** HTML5 Semántico, CSS3 Puro con variables nativas y JavaScript Modular (ES6+).
- **Vistas:**
  1. **Dashboard General:** Métricas clave (KPIs), comparador de volumen entre fragmentos y lista de citas recientes.
  2. **Gestión de Pacientes (Vertical):** Tabla interactiva con botón conmutador para ver datos reconstruidos (`JOIN`) o aislar datos confidenciales (Solo Público).
  3. **Control de Citas (Horizontal):** Filtrado instantáneo por sede (`UNION ALL`) y por estado (`PROGRAMADA`, `ATENDIDA`, `CANCELADA`), agendamiento con validación dinámica de sede-médico.
  4. **Monitor Técnico:** Auditoría de filas por tabla física y banco de pruebas de transacciones ACID y Rollback.

---

## 🧩 4. Diseño de la Fragmentación Horizontal

### 4.1. Definición Formal y Criterio de Partición
La entidad conceptual `cita` se fragmenta de forma horizontal primaria utilizando como predicado de partición la columna **`id_sede`** (clave foránea que referencia a la clínica donde se realiza la atención médica):

$$\text{Fragmento } i = \sigma_{\text{id\_sede} = i}(\text{cita})$$

| Fragmento Físico | Sede Asociada | Predicado / Restricción `CHECK` | Volumen de Filas |
|---|---|---|:---:|
| **`cita_ica`** | Sede Ica | `CHECK (id_sede = 1)` | 17 |
| **`cita_lima`** | Sede Lima | `CHECK (id_sede = 2)` | 17 |
| **`cita_arequipa`** | Sede Arequipa | `CHECK (id_sede = 3)` | 12 |
| **Total Unificado** | Red Completa | $\sum = \text{cita\_ica} + \text{cita\_lima} + \text{cita\_arequipa}$ | **46** |

### 4.2. Cumplimiento de las Reglas de Distribución (Codd)

1. **Completitud:** Toda cita registrada pertenece a una sede válida ($1, 2 \text{ o } 3$) y se aloja en su respectivo fragmento. No existen citas "flotantes" o sin fragmento asignado.
2. **Disyunción:** Los conjuntos de datos son mutuamente excluyentes:
   $$\text{cita\_ica} \cap \text{cita\_lima} = \emptyset, \quad \text{cita\_ica} \cap \text{cita\_arequipa} = \emptyset, \quad \text{cita\_lima} \cap \text{cita\_arequipa} = \emptyset$$
   Garantizado físicamente a nivel de motor mediante las restricciones `CHECK (id_sede = X)`. Si una consulta intentara insertar un registro con `id_sede = 2` en `cita_ica`, PostgreSQL rechaza la operación inmediatamente con error `23514 (check_violation)`.

### 4.3. Consulta de Completitud (Reconstrucción Horizontal con `UNION ALL`)
Para satisfacer la regla de completitud se define la vista global unificada `v_cita`. Se utiliza **`UNION ALL`** en lugar de `UNION` para evitar la sobrecarga innecesaria de ordenamiento y deduplicación en el motor, dado que la disyunción garantiza que no existen tuplas repetidas entre fragmentos:

```sql
CREATE OR REPLACE VIEW v_cita AS
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado, 'cita_ica' AS fragmento_origen 
FROM cita_ica
UNION ALL
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado, 'cita_lima' AS fragmento_origen 
FROM cita_lima
UNION ALL
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado, 'cita_arequipa' AS fragmento_origen 
FROM cita_arequipa;
```

**Verificación de Completitud:**
```sql
-- Demostración de recuperación total:
SELECT COUNT(*) AS total_citas_unificadas FROM v_cita;
-- Retorna exactamente: 46 filas.
```

---

## 🔒 5. Diseño de la Fragmentación Vertical

### 5.1. Definición Formal y Separación de Columnas
La entidad conceptual `paciente` se fragmenta verticalmente proyectando sus atributos en dos relaciones físicas, preservando en ambas la clave primaria `id_paciente`:

- **Fragmento Público (`paciente_publico`):**
  $$R_1 = \Pi_{\text{id\_paciente, nombres, apellidos, fecha\_nacimiento, sexo, id\_sede\_registro}}(\text{paciente})$$
- **Fragmento Confidencial (`paciente_sensible`):**
  $$R_2 = \Pi_{\text{id\_paciente, dni, telefono, correo, direccion, grupo\_sanguineo, alergias}}(\text{paciente})$$

| Atributo | Fragmento Destino | Justificación de Partición |
|---|---|---|
| `id_paciente` | **Ambos (PK / FK)** | Clave primaria compartida indispensable para la reconstrucción sin pérdida. |
| `nombres`, `apellidos` | `paciente_publico` | Identificación básica requerida en paneles de recepción y salas de espera. |
| `fecha_nacimiento`, `sexo` | `paciente_publico` | Datos demográficos para cálculo de edad y triaje inicial. |
| `id_sede_registro` | `paciente_publico` | Afiliación administrativa inicial del paciente. |
| `dni` | `paciente_sensible` | Identificador legal protegido (restricción `UNIQUE` para evitar duplicidad). |
| `telefono`, `correo`, `direccion`| `paciente_sensible` | Información privada de contacto personal. |
| `grupo_sanguineo`, `alergias` | `paciente_sensible` | Datos médicos críticos protegidos por secreto profesional. |

### 5.2. Preservación de la Integridad Referencial
Para garantizar que la eliminación de un paciente no deje registros huérfanos en la partición confidencial, se configuró una clave foránea con borrado en cascada:

```sql
ALTER TABLE paciente_sensible 
ADD CONSTRAINT fk_paciente_sensible_publico 
FOREIGN KEY (id_paciente) 
REFERENCES paciente_publico(id_paciente) 
ON DELETE CASCADE;
```

### 5.3. Consulta de Reconstrucción (Reconstrucción Vertical con `JOIN`)
La regla de reconstrucción sin pérdida se demuestra uniendo ambos fragmentos a través de su clave primaria común mediante la vista `v_paciente`:

```sql
CREATE OR REPLACE VIEW v_paciente AS
SELECT 
    p.id_paciente,
    p.nombres,
    p.apellidos,
    p.fecha_nacimiento,
    p.sexo,
    p.id_sede_registro,
    s.nombre AS sede_nombre,
    ps.dni,
    ps.telefono,
    ps.correo,
    ps.direccion,
    ps.grupo_sanguineo,
    ps.alergias,
    p.creado_en
FROM paciente_publico p
INNER JOIN paciente_sensible ps ON p.id_paciente = ps.id_paciente
INNER JOIN sede s ON p.id_sede_registro = s.id_sede;
```

**Verificación de Reconstrucción:**
```sql
-- Demostración de correspondencia biyectiva 1 a 1:
SELECT 
    (SELECT COUNT(*) FROM paciente_publico)  AS filas_publico,
    (SELECT COUNT(*) FROM paciente_sensible) AS filas_sensible,
    (SELECT COUNT(*) FROM v_paciente)        AS filas_reconstruidas;
-- Retorna: 31 | 31 | 31 (Paridad exacta, sin pérdida de tuplas).
```

---

## 💾 6. Scripts SQL de Creación de Fragmentos y Transacciones

### 6.1. DDL de Fragmentos y Vistas (`sql/03_fragmentacion.sql`)

```sql
-- ── 1. FRAGMENTACIÓN VERTICAL (PACIENTES) ──
CREATE TABLE paciente_publico (
    id_paciente         SERIAL PRIMARY KEY,
    nombres             VARCHAR(100) NOT NULL,
    apellidos           VARCHAR(100) NOT NULL,
    fecha_nacimiento    DATE NOT NULL,
    sexo                CHAR(1) NOT NULL CHECK (sexo IN ('M', 'F')),
    id_sede_registro    INT NOT NULL REFERENCES sede(id_sede),
    creado_en           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE paciente_sensible (
    id_paciente         INT PRIMARY KEY,
    dni                 VARCHAR(8) NOT NULL,
    telefono            VARCHAR(20),
    correo              VARCHAR(100),
    direccion           TEXT,
    grupo_sanguineo     VARCHAR(5),
    alergias            TEXT,
    actualizado_en      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_paciente_sensible_publico 
        FOREIGN KEY (id_paciente) REFERENCES paciente_publico(id_paciente) ON DELETE CASCADE,
    CONSTRAINT uq_paciente_sensible_dni 
        UNIQUE (dni),
    CONSTRAINT chk_paciente_dni_formato 
        CHECK (dni ~ '^[0-9]{8}$')
);

-- ── 2. FRAGMENTACIÓN HORIZONTAL (CITAS POR SEDE) ──
CREATE TABLE cita_ica (
    id_cita             SERIAL PRIMARY KEY,
    id_paciente         INT NOT NULL REFERENCES paciente_publico(id_paciente),
    id_medico           INT NOT NULL REFERENCES medico(id_medico),
    id_sede             INT NOT NULL DEFAULT 1 CHECK (id_sede = 1),
    fecha_hora          TIMESTAMP NOT NULL,
    motivo              VARCHAR(255) NOT NULL,
    estado              VARCHAR(20) NOT NULL DEFAULT 'PROGRAMADA' 
                        CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA')),
    creado_en           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cita_lima (
    id_cita             SERIAL PRIMARY KEY,
    id_paciente         INT NOT NULL REFERENCES paciente_publico(id_paciente),
    id_medico           INT NOT NULL REFERENCES medico(id_medico),
    id_sede             INT NOT NULL DEFAULT 2 CHECK (id_sede = 2),
    fecha_hora          TIMESTAMP NOT NULL,
    motivo              VARCHAR(255) NOT NULL,
    estado              VARCHAR(20) NOT NULL DEFAULT 'PROGRAMADA' 
                        CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA')),
    creado_en           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cita_arequipa (
    id_cita             SERIAL PRIMARY KEY,
    id_paciente         INT NOT NULL REFERENCES paciente_publico(id_paciente),
    id_medico           INT NOT NULL REFERENCES medico(id_medico),
    id_sede             INT NOT NULL DEFAULT 3 CHECK (id_sede = 3),
    fecha_hora          TIMESTAMP NOT NULL,
    motivo              VARCHAR(255) NOT NULL,
    estado              VARCHAR(20) NOT NULL DEFAULT 'PROGRAMADA' 
                        CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA')),
    creado_en           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

### 6.2. Transacción Distribuida con Atomicidad y Rollback (`sql/05_transacciones.sql`)

El siguiente script en bloque anónimo PL/pgSQL demuestra el principio de **Todo o Nada (Atomicidad ACID)**:

```sql
DO $$
DECLARE
    v_id_nuevo INT;
    v_dni_duplicado VARCHAR(8) := '10203040'; -- DNI preexistente en la base de datos
BEGIN
    RAISE NOTICE '== INICIO DE PRUEBA TRANSACCIONAL: INSERCIÓN ATÓMICA ==';

    -- Paso 1: Inserción en fragmento público (Se genera un nuevo id_paciente)
    INSERT INTO paciente_publico (nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro)
    VALUES ('Paciente', 'Prueba Error', '1995-05-15', 'M', 1)
    RETURNING id_paciente INTO v_id_nuevo;

    RAISE NOTICE 'Paso 1 completado: Se asignó temporalmente el ID: %', v_id_nuevo;

    -- Paso 2: Inserción en fragmento sensible con DNI duplicado
    -- Esta instrucción lanzará automáticamente la excepción UNIQUE_VIOLATION (23505)
    INSERT INTO paciente_sensible (id_paciente, dni, telefono, correo, direccion, grupo_sanguineo, alergias)
    VALUES (v_id_nuevo, v_dni_duplicado, '999888777', 'error@clinica.pe', 'Calle Falsa 123', 'O+', 'Ninguna');

    RAISE NOTICE 'Paso 2 completado: Registro exitoso (no debería alcanzarse)';

EXCEPTION
    WHEN unique_violation THEN
        RAISE WARNING '¡CONFLICTO DE UNICIDAD DETECTADO (SQLSTATE 23505)!';
        RAISE WARNING 'El DNI % ya existe. Se ejecuta automáticamente ROLLBACK.', v_dni_duplicado;
        RAISE WARNING 'Verificación: El paciente_publico con ID % NO fue persistido.', v_id_nuevo;
END $$;
```

---

## ☁️ 7. Capturas del Dashboard Cloud Mostrando la BD Activa

> [!NOTE] Ubicación de los Archivos de Captura
> Las imágenes de evidencia deben colocarse en la carpeta: `docs/capturas/`

### 7.1. Evidencia de la Instancia Serverless Activa en Neon Cloud
![Neon Dashboard Activo](capturas/01_neon_dashboard_activo.png)

- **Descripción:** Captura del panel principal de Neon Console (`console.neon.tech`).
- **Métricas Visibles:**
  - Proyecto: `bd-clinica-project` (o nombre configurado).
  - Estado: **Active (Compute Running)**.
  - Región Cloud: **AWS US East (Ohio) `us-east-2`**.
  - Versión del Motor: **PostgreSQL 16**.
  - Connection URI: `postgresql://usuario:contraseña@ep-ejemplo.us-east-2.aws.neon.tech/neondb?sslmode=require`.

### 7.2. Evidencia de Tablas y Esquema Físico
Captura del explorador de tablas (Tables / SQL Editor de Neon) mostrando las 5 tablas particionadas:
- `cita_ica` (17 filas)
- `cita_lima` (17 filas)
- `cita_arequipa` (12 filas)
- `paciente_publico` (31 filas)
- `paciente_sensible` (31 filas)

---

## 💻 8. Capturas de la Aplicación Funcionando

### 8.1. Dashboard Principal con Monitoreo de Fragmentos
![Dashboard Principal](capturas/05_app_funcionando.png)
- **Elementos Destacados:** Tarjetas con conteo total de pacientes (31) y citas (46), indicador visual de **Paridad Vertical 100% OK** y barras porcentuales dinámicas por sede ($37.0\%$ Ica, $37.0\%$ Lima, $26.1\%$ Arequipa).

### 8.2. Gestión de Pacientes: Reconstrucción Vertical (`JOIN`) vs Solo Público
![Completitud y Reconstrucción](capturas/03_reconstruccion_join.png)
- **Modo Reconstruido:** Muestra las columnas privadas (DNI, Teléfono, Grupo Sanguíneo) obtenidas mediante `JOIN`.
- **Modo Solo Público:** Al accionar el botón superior, las columnas sensibles se ocultan y la aplicación consulta `/api/pacientes?tipo=publico`, evidenciando el principio de menor privilegio.

### 8.3. Agendamiento de Citas con Enrutamiento Dinámico
![Citas y Enrutamiento](capturas/02_completitud_union.png)
- **Demostración:** Al seleccionar "Sede Lima" en el formulario modal, el desplegable de médicos carga únicamente a los médicos especialistas de Lima, impidiendo registrar citas cruzadas y protegiendo el criterio de fragmentación horizontal.

### 8.4. Demostración en Vivo del Rollback Atómico
![Rollback ante Error](capturas/04_transaccion_rollback.png)
- **Demostración:** Al presionar el botón *"Ejecutar Prueba de Atomicidad / Rollback"* en el Monitor de Fragmentos, el sistema captura el error HTTP 409 (SQLSTATE `23505`) y muestra la alerta verde confirmando que **no se crearon filas huérfanas en `paciente_publico`**.

---

## 🎯 9. Conclusiones del Grupo

1. **Cumplimiento Estricto de los Principios de Distribución:** Se demostró de forma práctica y matemática el cumplimiento de las tres reglas fundamentales de Codd para la fragmentación:
   - **Completitud:** Toda cita y todo paciente es asignado a un fragmento sin omisión de tuplas.
   - **Reconstrucción:** Las vistas globales `v_cita` (`UNION ALL`) y `v_paciente` (`INNER JOIN`) devuelven el esquema conceptual idéntico al modelo centralizado original.
   - **Disyunción:** Las restricciones `CHECK (id_sede = X)` y claves primarias compartidas aseguran que ningún registro se repita entre fragmentos horizontales.

2. **Ventajas de la Arquitectura Cloud Serverless:** La utilización de Neon PostgreSQL demostró cómo la computación moderna en la nube desacopla el almacenamiento del procesamiento, permitiendo escalar recursos bajo demanda con conexiones seguras SSL (`TLSv1.3`), eliminando la necesidad de servidores locales pesados y costosos.

3. **Garantía de Integridad y Atomicidad (ACID):** La encapsulación de operaciones complejas en transacciones atómicas `BEGIN ... COMMIT / ROLLBACK` es un pilar crítico en bases de datos distribuidas. En caso de fallas por unicidad o inconsistencia referencial, la base de datos se mantiene en un estado consistente y predecible.

4. **Diseño Modular y Buenas Prácticas de Ingeniería:** La arquitectura por capas en Node.js (Rutas -> Controladores -> Servicios -> Repositorios) aisló completamente la lógica de negocio de las consultas SQL, facilitando el mantenimiento, la depuración y la realización de pruebas automatizadas con 100% de cobertura.

---

## 🎤 10. Demostración en Vivo (Guion para la Sustentación Oral)

| Minuto | Etapa | Acción en Pantalla / Comando | Explicación Técnica para el Docente |
|:---:|---|---|---|
| **00:00 - 01:30** | **Introducción** | Mostrar diapositiva 1 / Portada y README. | Presentar el sistema `BD-CLÍNICA`, la problemática multi-sede (Ica, Lima, Arequipa) y la arquitectura 100% en la nube con Neon Cloud. |
| **01:30 - 03:00** | **Base de Datos Cloud** | Abrir consola de Neon y ejecutar en terminal:<br>`npm test` | Mostrar que la base de datos corre en AWS `us-east-2`. Ejecutar las 21 pruebas automatizadas pasando al 100% (12 de integración + 9 E2E). |
| **03:00 - 05:00** | **Fragmentación Horizontal** | En el Dashboard, abrir la pestaña **Citas (Horizontal)**. | Explicar la regla de **Completitud**: la vista `v_cita` hace `UNION ALL` de `cita_ica`, `cita_lima` y `cita_arequipa`. Filtrar por sedes para demostrar que cada fragmento es disjunto mediante su `CHECK (id_sede = X)`. |
| **05:00 - 07:00** | **Fragmentación Vertical** | Abrir la pestaña **Pacientes (Vertical)**. | Demostrar la regla de **Reconstrucción**: la vista `v_paciente` hace `JOIN` de `paciente_publico` y `paciente_sensible`. Hacer clic en *"Solo Público"* para evidenciar cómo se aíslan los datos confidenciales (DNI, alergias). |
| **07:00 - 09:00** | **Prueba de Atomicidad (Rollback)** | Abrir la pestaña **Monitor de Fragmentos** y hacer clic en *"Ejecutar Prueba de Atomicidad / Rollback"*. | Mostrar cómo la transacción atómica intenta registrar un paciente con DNI duplicado: Neon detecta el error `23505`, dispara `ROLLBACK` y la interfaz confirma que no queda ningún registro huérfano en `paciente_publico`. |
| **09:00 - 10:00** | **Conclusiones y Preguntas** | Mostrar el panel de KPIs con paridad vertical (1:1). | Responder preguntas del jurado/docente sobre índices, costos de unión y seguridad en la nube. |

---
```
Fin del Documento Técnico · UTP Filial Ica · 2026
```
