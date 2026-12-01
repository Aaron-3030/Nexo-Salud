// =====================================================================
// BD-CLINICA · Capa de Middlewares
// Archivo: src/middlewares/security-headers.js
// Propósito: Aplicación de cabeceras de seguridad HTTP y protección anti-fingerprinting
// =====================================================================

/**
 * Middleware que inyecta cabeceras de seguridad HTTP estándar sin librerías externas.
 * Protege contra Clickjacking y MIME-Sniffing, limita la información de referencia
 * y evita que las respuestas de la API (datos de pacientes) queden en caché.
 *
 * Nota sobre XSS: la protección real contra XSS se logra escapando todo dato
 * antes de pintarlo en pantalla (frontend) y con una Content-Security-Policy.
 * La cabecera X-XSS-Protection se eliminó: está obsoleta, los navegadores
 * modernos la ignoran y en algunos casos introducía vulnerabilidades.
 * La Content-Security-Policy (abajo) es la segunda barrera: aunque algún dato
 * llegara a insertarse como HTML, el navegador se niega a ejecutar scripts en línea.
 */

// Política de contenido: solo scripts propios (sin <script> ni onclick en línea),
// conexiones solo al mismo servidor y las tipografías de Google Fonts que usa la interfaz.
// 'unsafe-inline' se admite únicamente en ESTILOS (los scripts siguen bloqueados): la
// interfaz usa algunos atributos style="..." y no representan un riesgo de ejecución.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function securityHeaders(req, res, next) {
  // 1. Evitar que la aplicación sea embebida en frames/iframes (Anti-Clickjacking)
  res.setHeader('X-Frame-Options', 'DENY');

  // 2. Forzar al navegador a respetar el Content-Type declarado (Anti-MIME Sniffing)
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // 3. Política de referencia estricta
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // 4. Restricción básica de permisos del navegador
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');

  // 5. Content-Security-Policy: bloquea scripts en línea y orígenes no previstos
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);

  // 6. Las respuestas de la API contienen datos de pacientes: que no se guarden en caché
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
  }

  next();
}

module.exports = securityHeaders;
