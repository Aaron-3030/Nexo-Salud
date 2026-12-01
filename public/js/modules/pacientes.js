// =====================================================================
// BD-CLINICA · Módulo de Gestión de Pacientes (Fragmentación Vertical)
// Archivo: public/js/modules/pacientes.js
//
// Principio de mínimo privilegio: la tabla se abre en el modo "Solo Público"
// (solo el fragmento paciente_publico). Los datos confidenciales únicamente se
// descargan cuando la persona elige el modo "Reconstruido (JOIN)".
// Para abrir la aplicación en el modo completo, cambiar VISTA_INICIAL a 'completa'.
// =====================================================================

const PacientesModule = (() => {
  const VISTA_INICIAL = 'publica'; // 'publica' | 'completa'

  let pacientes = [];
  let vista = VISTA_INICIAL;
  let filtro = '';
  let paginador;
  let esperaBusqueda;
  let numeroConsulta = 0; // descarta respuestas viejas si se cambia de modo rápidamente
  let consultaDni = 0;
  const nombresDni = ['nombres', 'apellidos'];
  let sugerenciasDni = {};

  const esPublica = () => vista === 'publica';
  const columnasVisibles = () => esPublica() ? 6 : 8;

  // ── Lectura ──

  async function cargarPacientes() {
    clearTimeout(esperaBusqueda);
    const tbody = document.getElementById('pacientes-table-body');
    if (!tbody) return;

    const consulta = ++numeroConsulta;
    const columnas = columnasVisibles();
    const { limit, cursor } = paginador.iniciarCarga();
    UI.render(tbody, UI.html`<tr><td colspan="${columnas}" class="empty-state">Cargando pacientes…</td></tr>`);

    try {
      const datos = await API.get(API.url('/pacientes', { vista, q: filtro, limit, despues_de: cursor }));
      if (consulta !== numeroConsulta) return; // llegó una respuesta de un modo anterior
      const filas = paginador.recibir(datos);
      if (!filas) return;
      pacientes = filas;
      renderizarTabla();
    } catch (err) {
      if (consulta !== numeroConsulta) return;
      paginador.fallo();
      UI.render(tbody, UI.html`<tr><td colspan="${columnas}" class="empty-state con-error">Error al cargar pacientes: ${err.message}</td></tr>`);
      UI.showToast('Error', 'No se pudo obtener la lista de pacientes.', 'error');
    }
  }

  function renderizarTabla() {
    const tbody = document.getElementById('pacientes-table-body');
    if (!tbody) return;

    // Las columnas confidenciales solo existen en el modo reconstruido
    document.querySelectorAll('#view-pacientes .col-sensible').forEach((th) => { th.hidden = esPublica(); });

    if (pacientes.length === 0) {
      const mensaje = filtro.trim() ? 'Ningún paciente coincide con la búsqueda.' : 'No se encontraron pacientes registrados.';
      UI.render(tbody, UI.html`<tr><td colspan="${columnasVisibles()}" class="empty-state">${mensaje}</td></tr>`);
      return;
    }

    const iniciales = (p) => {
      const n = (p.nombres || '').trim().charAt(0).toUpperCase();
      const a = (p.apellidos || '').trim().charAt(0).toUpperCase();
      return `${n}${a}` || 'P';
    };

    UI.render(tbody, UI.html`${pacientes.map((p) => UI.html`
      <tr role="row">
        <td role="cell" class="col-id" data-col="Código">#${p.id_paciente}</td>
        <td role="cell" data-col="Paciente">
          <span class="patient-avatar">${iniciales(p)}</span>
          <strong>${p.nombres} ${p.apellidos}</strong>
        </td>
        <td role="cell" data-col="Sede">${UI.getSedeBadge(p.id_sede_registro, p.sede_nombre)}</td>
        <td role="cell" data-col="Sexo"><span class="badge-tag neutro">${p.sexo === 'M' ? 'Masculino' : 'Femenino'}</span></td>
        <td role="cell" class="col-fecha" data-col="Fecha de nacimiento">${UI.formatDate(p.fecha_nacimiento)}</td>
        ${esPublica() ? '' : UI.html`
          <td role="cell" class="col-mono" data-col="DNI">${p.dni || '-'}</td>
          <td role="cell" data-col="Teléfono">${p.telefono || '-'}</td>`}
        <td role="cell" class="celda-acciones" data-col="Acciones" data-requiere-operacion>
          <div class="cell-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-accion="editar" data-id="${p.id_paciente}"
                    title="Editar ficha" aria-label="${`Editar ficha de ${p.nombres} ${p.apellidos}`}">${UI.icono('editar')}<span class="accion-texto">Editar ficha</span></button>
          </div>
        </td>
      </tr>`)}`);
  }

  // ── Modo de consulta ──

  function cambiarVista(nuevaVista) {
    if (vista === nuevaVista) return;
    vista = nuevaVista;
    paginador.reiniciar();
    actualizarControles();
    cargarPacientes();
  }

  function actualizarControles() {
    const btnJoin = document.getElementById('toggle-paciente-join');
    const btnPublic = document.getElementById('toggle-paciente-public');
    if (btnJoin && btnPublic) {
      btnJoin.classList.toggle('active', !esPublica());
      btnPublic.classList.toggle('active', esPublica());
      btnJoin.setAttribute('aria-pressed', String(!esPublica()));
      btnPublic.setAttribute('aria-pressed', String(esPublica()));
    }
    const buscador = document.getElementById('input-search-paciente');
    if (buscador) {
      buscador.placeholder = esPublica()
        ? 'Buscar por nombres o apellidos...'
        : 'Buscar por nombres, apellidos o DNI...';
    }
  }

  // ── Formulario y Stepper (Divulgación Progresiva) ──

  let pasoActual = 1;

  function irAPaso(paso) {
    pasoActual = paso;
    const pane1 = document.getElementById('pane-paciente-1');
    const pane2 = document.getElementById('pane-paciente-2');
    const ind1 = document.getElementById('step-ind-paciente-1');
    const ind2 = document.getElementById('step-ind-paciente-2');
    const line = document.getElementById('step-line-paciente');
    const btnPrev = document.getElementById('btn-paciente-prev');
    const btnNext = document.getElementById('btn-paciente-next');
    const btnSubmit = document.getElementById('btn-submit-paciente');

    if (!pane1 || !pane2) return;

    const sensibleHabilitado = !document.getElementById('fieldset-sensible').disabled;

    if (!sensibleHabilitado) {
      // Modo solo público: solo se muestra el paso 1
      pane1.classList.remove('hidden-step');
      pane2.classList.add('hidden-step');
      if (ind1) { ind1.classList.add('active'); ind1.classList.remove('completed'); }
      if (ind2) { ind2.classList.remove('active', 'completed'); }
      if (line) line.classList.remove('active');
      if (btnPrev) btnPrev.classList.add('hidden-step');
      if (btnNext) btnNext.classList.add('hidden-step');
      if (btnSubmit) btnSubmit.classList.remove('hidden-step');
      return;
    }

    if (paso === 1) {
      pane1.classList.remove('hidden-step');
      pane2.classList.add('hidden-step');
      if (ind1) { ind1.classList.add('active'); ind1.classList.remove('completed'); }
      if (ind2) { ind2.classList.remove('active', 'completed'); }
      if (line) line.classList.remove('active');
      if (btnPrev) btnPrev.classList.add('hidden-step');
      if (btnNext) btnNext.classList.remove('hidden-step');
      if (btnSubmit) btnSubmit.classList.add('hidden-step');
    } else {
      pane1.classList.add('hidden-step');
      pane2.classList.remove('hidden-step');
      if (ind1) { ind1.classList.remove('active'); ind1.classList.add('completed'); }
      if (ind2) { ind2.classList.add('active'); }
      if (line) line.classList.add('active');
      if (btnPrev) btnPrev.classList.remove('hidden-step');
      if (btnNext) btnNext.classList.add('hidden-step');
      if (btnSubmit) btnSubmit.classList.remove('hidden-step');
    }
  }

  function validarPaso1() {
    const dni = document.getElementById('paciente-dni');
    const nombres = document.getElementById('paciente-nombres');
    const apellidos = document.getElementById('paciente-apellidos');
    const nacimiento = document.getElementById('paciente-nacimiento');
    const sexo = document.getElementById('paciente-sexo');
    const sede = document.getElementById('paciente-sede');

    return dni.reportValidity() && nombres.reportValidity() && apellidos.reportValidity() && nacimiento.reportValidity() && sexo.reportValidity() && sede.reportValidity();
  }

  function prepararIdentificacion({ crear, visible }) {
    consultaDni += 1;
    sugerenciasDni = {};
    document.getElementById('paciente-nacimiento').max = Gestion.diaLima();
    document.getElementById('grupo-dni-paciente').hidden = !visible;
    document.getElementById('paciente-dni').disabled = !crear;
    document.getElementById('estado-dni-paciente').textContent = crear && document.documentElement.dataset.demoDni === 'activa'
      ? 'Puedes probar el autocompletado con el DNI ficticio 00000000.' : '';
  }

  async function autocompletarDni({ target: dni }) {
    if (dni.disabled || document.documentElement.dataset.demoDni !== 'activa') return;
    const turno = ++consultaDni;
    const documento = dni.value;
    const estado = document.getElementById('estado-dni-paciente');
    for (const nombre of nombresDni) {
      const campo = document.getElementById('paciente-' + nombre);
      if (campo.value === sugerenciasDni[nombre]) campo.value = '';
    }
    sugerenciasDni = {};
    estado.textContent = '';
    if (!/^[0-9]{8}$/.test(documento)) return;

    const sigueVigente = () => turno === consultaDni && dni.value === documento && !dni.disabled
      && document.getElementById('modal-paciente').classList.contains('active');
    estado.textContent = 'Buscando datos de demostración…';
    try {
      const { sugerencia } = await API.post('/pacientes/consultar-dni', { dni: documento });
      if (!sigueVigente()) return;
      if (!sugerencia) {
        estado.textContent = 'Escribe los datos del paciente para continuar.';
        return;
      }
      for (const nombre of nombresDni) {
        const campo = document.getElementById('paciente-' + nombre);
        if (!campo.value.trim()) {
          campo.value = sugerencia[nombre];
          sugerenciasDni[nombre] = campo.value;
        }
      }
      estado.textContent = 'Datos ficticios de ejemplo. Revisa los nombres y completa la ficha.';
    } catch {
      if (sigueVigente()) estado.textContent = 'Puedes continuar escribiendo los datos manualmente.';
    }
  }

  /** Muestra u oculta el bloque confidencial del formulario (oculto = deshabilitado: no se valida ni se envía). */
  function mostrarBloqueSensible(visible) {
    const bloque = document.getElementById('fieldset-sensible');
    const stepper = document.getElementById('stepper-paciente');
    if (!bloque) return;
    bloque.hidden = !visible;
    bloque.disabled = !visible;
    if (stepper) stepper.hidden = !visible;
  }

  function abrirCrear() {
    document.getElementById('form-paciente').reset();
    document.getElementById('paciente-id').value = '';
    document.getElementById('modal-paciente-title').textContent = 'Registrar paciente';
    prepararIdentificacion({ crear: true, visible: true });
    mostrarBloqueSensible(true);
    irAPaso(1);
    UI.openModal('modal-paciente');
  }

  async function abrirEditar(idPaciente) {
    try {
      // En el modo público solo se lee (y se edita) el fragmento público
      const p = await API.get(API.url(`/pacientes/${idPaciente}`, { vista }));
      document.getElementById('form-paciente').reset();
      document.getElementById('paciente-id').value = p.id_paciente;
      prepararIdentificacion({ crear: false, visible: !esPublica() });

      document.getElementById('paciente-nombres').value = p.nombres || '';
      document.getElementById('paciente-apellidos').value = p.apellidos || '';
      document.getElementById('paciente-nacimiento').value = p.fecha_nacimiento ? String(p.fecha_nacimiento).substring(0, 10) : '';
      document.getElementById('paciente-sexo').value = p.sexo || '';
      document.getElementById('paciente-sede').value = String(p.id_sede_registro || '1');

      if (esPublica()) {
        document.getElementById('modal-paciente-title').textContent = `Editar datos básicos · paciente #${p.id_paciente}`;
        mostrarBloqueSensible(false);
      } else {
        document.getElementById('modal-paciente-title').textContent = `Editar ficha y contacto · paciente #${p.id_paciente}`;
        mostrarBloqueSensible(true);
        document.getElementById('paciente-dni').value = p.dni || '';
        document.getElementById('paciente-telefono').value = p.telefono || '';
        document.getElementById('paciente-correo').value = p.correo || '';
        document.getElementById('paciente-direccion').value = p.direccion || '';
      }

      irAPaso(1);
      UI.openModal('modal-paciente');
    } catch (err) {
      UI.showToast('Error', err.message || 'No se pudo cargar el paciente para edición.', 'error');
    }
  }

  async function guardarPaciente(e) {
    e.preventDefault();
    const id = document.getElementById('paciente-id').value;
    const esEdicion = Boolean(id);
    const btnSubmit = document.getElementById('btn-submit-paciente');
    if (btnSubmit.disabled) return;

    const valor = (campo) => document.getElementById(campo).value;
    const payload = {
      nombres: valor('paciente-nombres'),
      apellidos: valor('paciente-apellidos'),
      fecha_nacimiento: valor('paciente-nacimiento'),
      sexo: valor('paciente-sexo'),
      id_sede_registro: Number(valor('paciente-sede'))
    };

    // Los campos opcionales vacíos se borran cuando el contacto está visible.
    if (!document.getElementById('fieldset-sensible').disabled) {
      Object.assign(payload, {
        telefono: valor('paciente-telefono'),
        correo: valor('paciente-correo'),
        direccion: valor('paciente-direccion'),
      });
    }
    if (!esEdicion) payload.dni = valor('paciente-dni');

    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Guardando datos...';
    try {
      if (esEdicion) {
        await API.put(`/pacientes/${id}`, payload);
        UI.showToast('Ficha actualizada', `Se guardaron los cambios del paciente #${id}.`, 'success');
      } else {
        const res = await API.post('/pacientes', payload);
        UI.showToast('Paciente registrado', `Código del paciente #${res.id_paciente}.`, 'success');
      }

      UI.closeModal('modal-paciente');
      await cargarPacientes();
      App.recargarSiIniciada('dashboard');
      App.recargarSiIniciada('distribucion');
    } catch (err) {
      UI.showToast('No se pudo guardar la ficha', err.message, 'error', 6000);
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Guardar paciente';
    }
  }

  // ── Inicio ──

  function init() {
    paginador = UI.paginador('paginacion-pacientes', (p) => p.id_paciente, cargarPacientes);
    // 1. Buscador en tiempo real: el texto se conserva al recargar la tabla
    const buscador = document.getElementById('input-search-paciente');
    if (buscador) {
      buscador.addEventListener('input', (e) => {
        filtro = e.target.value;
        numeroConsulta += 1;
        paginador.reiniciar();
        clearTimeout(esperaBusqueda);
        esperaBusqueda = setTimeout(cargarPacientes, 250);
      });
    }

    // 2. Alternador de modo (JOIN vs público)
    const btnJoin = document.getElementById('toggle-paciente-join');
    const btnPublic = document.getElementById('toggle-paciente-public');
    if (btnJoin) btnJoin.addEventListener('click', () => cambiarVista('completa'));
    if (btnPublic) btnPublic.addEventListener('click', () => cambiarVista('publica'));
    actualizarControles();

    // 3. Acciones de cada fila: un único listener (sin onclick en las filas)
    UI.delegar(document.getElementById('pacientes-table-body'), 'click', '[data-accion]', (e, boton) => {
      const id = Number(boton.dataset.id);
      if (boton.dataset.accion === 'editar') abrirEditar(id);
    });

    // 4. Botón Nuevo Paciente y Formulario
    const btnNuevo = document.getElementById('btn-nuevo-paciente');
    if (btnNuevo) btnNuevo.addEventListener('click', abrirCrear);

    const form = document.getElementById('form-paciente');
    form.addEventListener('submit', guardarPaciente);
    UI.revelarPasoInvalido(form, irAPaso);
    document.getElementById('paciente-dni').addEventListener('input', autocompletarDni);

    // 5. Navegación del stepper
    const btnNext = document.getElementById('btn-paciente-next');
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        if (validarPaso1()) irAPaso(2);
      });
    }

    const btnPrev = document.getElementById('btn-paciente-prev');
    if (btnPrev) {
      btnPrev.addEventListener('click', () => irAPaso(1));
    }

    const ind1 = document.getElementById('step-ind-paciente-1');
    if (ind1) ind1.addEventListener('click', () => irAPaso(1));

    const ind2 = document.getElementById('step-ind-paciente-2');
    if (ind2) {
      ind2.addEventListener('click', () => {
        if (validarPaso1()) irAPaso(2);
      });
    }

    cargarPacientes();
  }

  return {
    init,
    abrirCrear,
    recargar: cargarPacientes
  };
})();
