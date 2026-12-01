// =====================================================================
// BD-CLINICA · Capa de Interfaz y Utilidades de UI
// Archivo: public/js/ui.js
//
// Seguridad: todo texto que venga de la base de datos (nombres, motivos,
// mensajes de error...) debe pasar por UI.esc() o por la plantilla UI.html
// antes de insertarse como HTML. Así un nombre como <img onerror=...> se
// muestra como texto y no se ejecuta.
// =====================================================================

const UI = (() => {
  // ── 0. Escape de HTML (protección contra XSS) ──

  const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

  /**
   * Convierte un valor en texto seguro para insertarlo dentro de HTML
   * (contenido o atributos entre comillas). null/undefined -> cadena vacía.
   */
  function esc(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor).replace(/[&<>"'`]/g, (c) => ENTIDADES[c]);
  }

  /** Fragmento de HTML ya validado: la plantilla UI.html no lo vuelve a escapar. */
  class HtmlSeguro {
    constructor(texto) { this.texto = texto; }
    toString() { return this.texto; }
  }

  /** Marca un HTML construido por nosotros como seguro. No usar con datos del usuario. */
  function raw(texto) {
    return new HtmlSeguro(String(texto));
  }

  function aTextoSeguro(valor) {
    if (valor instanceof HtmlSeguro) return valor.texto;
    if (Array.isArray(valor)) return valor.map(aTextoSeguro).join('');
    return esc(valor);
  }

  /**
   * Plantilla etiquetada que ESCAPA cada valor interpolado:
   *   UI.html`<td>${paciente.nombres}</td>`
   * Para incrustar otro fragmento seguro (una insignia, una lista de filas) basta
   * con interpolarlo: los HtmlSeguro y los arreglos de HtmlSeguro no se escapan de nuevo.
   */
  function html(partes, ...valores) {
    let resultado = partes[0];
    valores.forEach((valor, i) => {
      resultado += aTextoSeguro(valor) + partes[i + 1];
    });
    return new HtmlSeguro(resultado);
  }

  /**
   * Inserta un fragmento en un elemento. Solo acepta HtmlSeguro (creado con
   * UI.html o UI.raw); cualquier otra cosa se muestra como texto plano.
   */
  function render(elemento, contenido) {
    if (!elemento) return;
    if (contenido instanceof HtmlSeguro) elemento.innerHTML = contenido.texto;
    else elemento.textContent = contenido === null || contenido === undefined ? '' : String(contenido);
  }

  /**
   * Delegación de eventos: un único listener en `raiz` atiende a todos los
   * elementos presentes y futuros que cumplan `selector`.
   *   UI.delegar(tbody, 'click', '[data-accion="eliminar"]', (e, boton) => {...})
   */
  function delegar(raiz, evento, selector, manejador) {
    if (!raiz) return;
    raiz.addEventListener(evento, (e) => {
      const objetivo = e.target instanceof Element ? e.target.closest(selector) : null;
      if (objetivo && raiz.contains(objetivo)) manejador(e, objetivo);
    });
  }

  // ── 1. Toasts / Notificaciones Flotantes ──

  const TIPOS_TOAST = ['info', 'success', 'error', 'warning'];
  const MAXIMO_TOASTS = 5;

  function showToast(title, message, type = 'info', duration = 4000) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const tipo = TIPOS_TOAST.includes(type) ? type : 'info';

    // Evita que se apilen indefinidamente si ocurren muchos errores seguidos
    while (container.children.length >= MAXIMO_TOASTS) container.firstElementChild.remove();

    const toast = document.createElement('div');
    toast.className = `toast toast-${tipo}`;
    toast.setAttribute('role', tipo === 'error' ? 'alert' : 'status');

    // textContent: el mensaje puede incluir texto del servidor y nunca se interpreta como HTML
    const contenido = document.createElement('div');
    contenido.className = 'toast-content';
    const encabezado = document.createElement('h4');
    encabezado.textContent = title;
    const cuerpo = document.createElement('p');
    cuerpo.textContent = message;
    contenido.append(encabezado, cuerpo);
    toast.appendChild(contenido);

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // ── 2. Control de Modales (con manejo de foco y teclado) ──

  const pilaDeModales = []; // [{ id, apertura }] el último es el modal visible

  const SELECTOR_ENFOCABLES = [
    'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  function elementosEnfocables(modal) {
    return [...modal.querySelectorAll(SELECTOR_ENFOCABLES)].filter((el) => el.offsetParent !== null);
  }

  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;

    if (!pilaDeModales.some((m) => m.id === modalId)) {
      pilaDeModales.push({ id: modalId, apertura: document.activeElement });
    }
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    // El foco entra al modal: primero el elemento marcado, si no el primer campo, si no el primer botón
    const destino = modal.querySelector('[data-autofocus]')
      || modal.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])')
      || elementosEnfocables(modal)[0];
    if (destino) destino.focus();
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;

    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');

    const posicion = pilaDeModales.findIndex((m) => m.id === modalId);
    const apertura = posicion >= 0 ? pilaDeModales.splice(posicion, 1)[0].apertura : null;

    if (pilaDeModales.length === 0) document.body.style.overflow = '';

    // El foco vuelve al elemento que abrió el modal (si todavía existe)
    if (apertura && document.contains(apertura) && typeof apertura.focus === 'function') apertura.focus();
  }

  // Teclado: Escape cierra el modal superior; Tab queda atrapado dentro de él
  document.addEventListener('keydown', (e) => {
    const tope = pilaDeModales[pilaDeModales.length - 1];
    if (!tope) return;
    const modal = document.getElementById(tope.id);
    if (!modal) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal(tope.id);
      return;
    }

    if (e.key === 'Tab') {
      const enfocables = elementosEnfocables(modal);
      if (enfocables.length === 0) { e.preventDefault(); return; }
      const primero = enfocables[0];
      const ultimo = enfocables[enfocables.length - 1];
      if (!modal.contains(document.activeElement)) {
        e.preventDefault();
        primero.focus();
      } else if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }
  });

  // Modal de confirmación genérico
  function confirmModal(title, message, onConfirm) {
    const modal = document.getElementById('modal-confirm');
    const titleEl = document.getElementById('modal-confirm-title');
    const msgEl = document.getElementById('modal-confirm-msg');
    const btnAccept = document.getElementById('btn-confirm-accept');

    if (!modal || !btnAccept) return;

    titleEl.textContent = title;
    msgEl.textContent = message;

    // Remover eventos previos clonando el botón
    const nuevoBtn = btnAccept.cloneNode(true);
    btnAccept.parentNode.replaceChild(nuevoBtn, btnAccept);

    nuevoBtn.addEventListener('click', async () => {
      nuevoBtn.disabled = true; // evita un segundo clic mientras se ejecuta la acción
      closeModal('modal-confirm');
      try {
        if (typeof onConfirm === 'function') await onConfirm();
      } finally {
        nuevoBtn.disabled = false;
      }
    });

    openModal('modal-confirm');
  }

  // ── 3. Formateadores y Renderizadores de Insignias ──

  const CLASES_SEDE = { 1: 'ica', 2: 'lima', 3: 'arequipa' };
  const NOMBRES_SEDE_POR_DEFECTO = { 1: 'Ica', 2: 'Lima', 3: 'Arequipa' };

  /** "Sede Ica" -> "Ica" (las insignias muestran el nombre corto). */
  function nombreCorto(nombre) {
    return String(nombre).replace(/^Sede\s+/i, '');
  }

  /**
   * Insignia de colores de una sede. El nombre se escapa siempre.
   * Devuelve un fragmento seguro (se puede interpolar tanto en plantillas
   * normales como en UI.html).
   */
  function getSedeBadge(idSede, nombreSede) {
    const id = Number(idSede);
    const clase = CLASES_SEDE[id] || 'sede-otra';

    let nombre = nombreSede ? nombreCorto(nombreSede) : '';
    if (!nombre && typeof Sedes !== 'undefined') nombre = Sedes.corto(id);
    if (!nombre) nombre = NOMBRES_SEDE_POR_DEFECTO[id] || `Sede ${id}`;

    return raw(`<span class="badge-sede ${clase}">${esc(nombre)}</span>`);
  }

  function getEstadoBadge(estado) {
    const est = String(estado || 'PROGRAMADA').toUpperCase();
    let clase = 'programada';

    if (est === 'ATENDIDA') clase = 'atendida';
    else if (est === 'CANCELADA') clase = 'cancelada';

    const etiqueta = est.charAt(0) + est.slice(1).toLowerCase();
    return raw(`<span class="badge-status ${clase}">${esc(etiqueta)}</span>`);
  }

  /**
   * "2026-12-14" -> "14/12/2026". Devuelve TEXTO PLANO: se inserta con UI.html
   * (que lo escapa) o con textContent, nunca concatenado directamente en HTML.
   */
  function formatDate(fechaStr) {
    if (!fechaStr) return '-';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fechaStr));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(fechaStr);
  }

  /**
   * "2026-12-14 10:30:00" -> "14/12/2026 10:30".
   * Se interpreta el TEXTO directamente: no se usa new Date(), que en Safari
   * no entiende el formato con espacio y en otros navegadores aplicaría la
   * zona horaria del equipo. La hora se muestra tal como está en la base de datos.
   * Devuelve TEXTO PLANO (ver formatDate).
   */
  function formatDateTime(fechaHoraStr) {
    if (!fechaHoraStr) return '-';
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(fechaHoraStr));
    return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(fechaHoraStr);
  }

  const relojLima = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23'
  });
  function formatInstantLima(instante) {
    const fecha = new Date(instante);
    return instante && Number.isFinite(fecha.getTime()) ? relojLima.format(fecha) : '—';
  }

  // ── 4. Iconos de las acciones de las tablas ──
  // Trazados SVG fijos (no provienen de datos del usuario).
  const TRAZOS_ICONOS = {
    editar: '<path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    eliminar: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    atender: '<polyline points="20 6 9 17 4 12"/>',
    cancelar: '<line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/>',
    reprogramar: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>'
  };

  /** Icono de 14 px para los botones de acción de las tablas. */
  function icono(nombre) {
    return raw(`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${TRAZOS_ICONOS[nombre] || ''}</svg>`);
  }

  // ── 5. Fechas locales para formularios ──

  const dos = (n) => String(n).padStart(2, '0');

  /** Fecha de hoy en el equipo del usuario, "AAAA-MM-DD" (no usa UTC). */
  function hoyISO(fecha = new Date()) {
    return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;
  }

  /** Valor para <input type="datetime-local"> en hora LOCAL: "AAAA-MM-DDTHH:MM". */
  function fechaHoraLocal(fecha = new Date()) {
    return `${hoyISO(fecha)}T${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`;
  }

  function prepararCamposNumericos() {
    const esNumerico = (campo) => campo instanceof Element && campo.matches('[data-solo-digitos]');
    document.addEventListener('beforeinput', (e) => {
      if (esNumerico(e.target) && e.data && /[^0-9]/.test(e.data)) e.preventDefault();
    });
    document.addEventListener('paste', (e) => {
      const campo = e.target;
      if (!esNumerico(campo)) return;
      const texto = e.clipboardData?.getData('text/plain') ?? '';
      const longitudRestante = campo.value.length - (campo.selectionEnd - campo.selectionStart);
      if (/[^0-9]/.test(texto) || longitudRestante + texto.length > campo.maxLength) e.preventDefault();
    });
    document.addEventListener('drop', (e) => {
      if (esNumerico(e.target)) e.preventDefault();
    });
    document.addEventListener('input', (e) => {
      const campo = e.target;
      if (esNumerico(campo) && (/[^0-9]/.test(campo.value) || campo.value.length > campo.maxLength)) campo.value = '';
    }, true);
  }

  function revelarPasoInvalido(form, irAPaso) {
    form.addEventListener('invalid', (e) => {
      const primero = Array.from(form.elements).find((campo) => campo.willValidate && !campo.validity.valid);
      if (primero !== e.target) return;
      const panel = primero.closest('.step-pane');
      if (panel?.classList.contains('hidden-step')) {
        irAPaso(Array.from(form.querySelectorAll('.step-pane')).indexOf(panel) + 1);
      }
    }, true);
  }

  function paginador(id, cursorDe, cargar) {
    const navegacion = document.getElementById(id);
    const anterior = navegacion.querySelector('[data-pagina-anterior]');
    const siguiente = navegacion.querySelector('[data-pagina-siguiente]');
    const etiqueta = navegacion.querySelector('[data-pagina-etiqueta]');
    const porPagina = 25;
    let cursores = [undefined];
    let cursorSiguiente;

    anterior.addEventListener('click', () => {
      cursores.pop();
      cargar();
    });
    siguiente.addEventListener('click', () => {
      cursores.push(cursorSiguiente);
      cargar();
    });

    function iniciarCarga() {
      anterior.disabled = true;
      siguiente.disabled = true;
      return { cursor: cursores[cursores.length - 1], limit: porPagina + 1 };
    }

    function reiniciar() {
      cursores = [undefined];
      iniciarCarga();
    }

    function mostrar(haySiguiente) {
      navegacion.hidden = cursores.length === 1 && !haySiguiente;
      anterior.disabled = cursores.length === 1;
      siguiente.disabled = !haySiguiente;
      etiqueta.textContent = `Página ${cursores.length}`;
    }

    function recibir(datos) {
      if (!datos.length && cursores.length > 1) {
        reiniciar();
        cargar();
        return null;
      }
      const haySiguiente = datos.length > porPagina;
      const filas = datos.slice(0, porPagina);
      cursorSiguiente = haySiguiente ? cursorDe(filas[filas.length - 1]) : undefined;
      mostrar(haySiguiente);
      return filas;
    }

    return { iniciarCarga, reiniciar, recibir, fallo: () => mostrar(false) };
  }

  return {
    esc,
    raw,
    html,
    render,
    delegar,
    paginador,
    showToast,
    openModal,
    closeModal,
    confirmModal,
    getSedeBadge,
    getEstadoBadge,
    icono,
    formatDate,
    formatDateTime,
    formatInstantLima,
    hoyISO,
    fechaHoraLocal,
    prepararCamposNumericos,
    revelarPasoInvalido
  };
})();
