// =====================================================================
// BD-CLINICA · Módulo de Gestión de Citas (Fragmentación Horizontal)
// Archivo: public/js/modules/citas.js
//
// Las acciones que ofrece cada fila siguen las reglas de negocio del servidor:
//   PROGRAMADA -> cancelar · editar
//   CANCELADA  -> reprogramar
//   ATENDIDA   -> ver en el historial del médico
// =====================================================================

const CitasModule = (() => {
  let citas = [];
  let filtroSede = '';
  let filtroEstado = '';
  let paginador;
  let numeroConsulta = 0;         // descarta respuestas viejas de la tabla
  let numeroConsultaMedicos = 0;  // descarta respuestas viejas del selector de médicos

  // Modo del formulario: 'crear' | 'editar' | 'reprogramar'
  let modo = 'crear';

  const columnasVisibles = () => document.documentElement.dataset.rolClinica === 'recepcion' ? 8 : 6;
  const dosDigitos = (n) => String(n).padStart(2, '0');

  // ── Conversión de fechas entre el formulario y la base de datos ──
  /** "2026-12-14T09:00" (formulario) -> "2026-12-14 09:00:00" (API) */
  const aFechaBD = (valor) => `${valor.replace('T', ' ').slice(0, 16)}:00`;
  /** "2026-12-14 09:00:00" (API) -> "2026-12-14T09:00" (formulario) */
  const aValorFormulario = (fechaBD) => String(fechaBD).slice(0, 16).replace(' ', 'T');

  function maniana9AM() {
    const diaLima = new Intl.DateTimeFormat('sv-SE',{ timeZone:'America/Lima' }).format(new Date());
    const fecha = new Date(diaLima+'T12:00:00Z');
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    return fecha.toISOString().slice(0,10)+'T09:00';
  }

  // ── Lectura ──

  async function cargarCitas() {
    const tbody = document.getElementById('citas-table-body');
    if (!tbody) return;

    const consulta = ++numeroConsulta;
    const columnas = columnasVisibles();
    const { limit, cursor } = paginador.iniciarCarga();
    UI.render(tbody, UI.html`<tr><td colspan="${columnas}" class="empty-state">Cargando citas…</td></tr>`);

    try {
      // Ambos filtros se aplican en el servidor: con una sede, la consulta toca solo ese fragmento
      const datos = await API.get(API.url('/citas', { id_sede: filtroSede, estado: filtroEstado, limit, antes_de: cursor }));
      if (consulta !== numeroConsulta) return;
      const filas = paginador.recibir(datos);
      if (!filas) return;
      citas = filas;
      renderizarTabla();
    } catch (err) {
      if (consulta !== numeroConsulta) return;
      paginador.fallo();
      UI.render(tbody, UI.html`<tr><td colspan="${columnas}" class="empty-state con-error">Error al cargar citas: ${err.message}</td></tr>`);
      UI.showToast('Error', 'No se pudieron consultar las citas.', 'error');
    }
  }

  function botonesDeAccion(c) {
    const boton = (accion, clase, icono, titulo) => UI.html`
      <button type="button" class="btn ${clase} btn-sm" data-accion="${accion}" data-id="${c.id_cita}"
              title="${titulo}" aria-label="${`${titulo} (cita #${c.id_cita})`}">${UI.icono(icono)}<span class="accion-texto">${titulo}</span></button>`;

    const botones = [];
    if (c.estado === 'PROGRAMADA') {
      botones.push(
        boton('cancelar', 'btn-secondary', 'cancelar', 'Cancelar la cita'),
        boton('editar', 'btn-secondary', 'editar', 'Editar la cita')
      );
    } else if (c.estado === 'CANCELADA') {
      botones.push(boton('reprogramar', 'btn-secondary', 'reprogramar', 'Reprogramar la cita'));
    }
    return botones;
  }

  function renderizarTabla() {
    const tbody = document.getElementById('citas-table-body');
    if (!tbody) return;

    if (citas.length === 0) {
      UI.render(tbody, UI.html`<tr><td colspan="${columnasVisibles()}" class="empty-state">No hay citas registradas para este filtro.</td></tr>`);
      return;
    }

    UI.render(tbody, UI.html`${citas.map((c) => UI.html`
      <tr role="row">
        <td role="cell" class="col-id" data-col="N.° de cita">#${c.id_cita}</td>
        <td role="cell" data-col="Paciente"><strong>${c.paciente || `Paciente #${c.id_paciente}`}</strong></td>
        <td role="cell" data-col="Médico">${c.medico || `Dr. #${c.id_medico}`}</td>
        <td role="cell" data-col="Sede">${UI.getSedeBadge(c.id_sede, c.sede_nombre)}</td>
        <td role="cell" class="col-fecha" data-col="Fecha y hora">${UI.formatDateTime(c.fecha_hora)}</td>
        <td role="cell" data-col="Motivo" data-requiere-operacion>${c.motivo || '-'}</td>
        <td role="cell" data-col="Estado">${UI.getEstadoBadge(c.estado)}</td>
        <td role="cell" class="celda-acciones" data-col="Acciones" data-requiere-operacion><div class="cell-actions">${botonesDeAccion(c)}</div></td>
      </tr>`)}`);
  }

  // ── Pestañas de sede (dibujadas desde el catálogo de la BD) ──

  function dibujarPestanas(sedes) {
    const contenedor = document.getElementById('tabs-sede');
    if (!contenedor || !sedes || sedes.length === 0) return; // sin catálogo se conservan las del HTML

    const activa = (valor) => filtroSede === valor;
    const sedesPermitidas = App.cuenta()?.id_sede ? sedes.filter((s) => s.id_sede === App.cuenta().id_sede) : sedes;
    UI.render(contenedor, UI.html`<span>Sede:</span>
      <button type="button" class="toggle-btn tab-sede ${activa('') ? 'active' : ''}" data-sede="" aria-pressed="${activa('')}">Todas las sedes</button>
      ${sedesPermitidas.map((s) => UI.html`<button type="button" class="toggle-btn tab-sede ${activa(String(s.id_sede)) ? 'active' : ''}" data-sede="${s.id_sede}" aria-pressed="${activa(String(s.id_sede))}">${Sedes.corto(s.id_sede) || s.nombre}</button>`)}`);
  }

  function seleccionarSede(valor) {
    if (filtroSede !== valor) paginador.reiniciar();
    filtroSede = valor;
    document.querySelectorAll('#tabs-sede .tab-sede').forEach((tab) => {
      const activa = tab.dataset.sede === valor;
      tab.classList.toggle('active', activa);
      tab.setAttribute('aria-pressed', String(activa));
    });
    cargarCitas();
  }

  // ── Selectores del formulario ──

  function llenarSelect(select, textoInicial, opciones) {
    const primera = document.createElement('option');
    primera.value = '';
    primera.textContent = textoInicial;
    select.replaceChildren(primera, ...opciones.map(({ valor, texto }) => {
      const opcion = document.createElement('option');
      opcion.value = String(valor);
      opcion.textContent = texto;
      return opcion;
    }));
  }

  async function poblarPacientesSelect(seleccionado) {
    const select = document.getElementById('cita-paciente');
    if (!select) return;
    try {
      // Una cita solo necesita nombre e id: se consulta únicamente el fragmento público
      const pacientes = await API.get(API.url('/pacientes', { vista: 'publica' }));
      llenarSelect(select, 'Seleccione el paciente...',
        pacientes.map((p) => ({ valor: p.id_paciente, texto: `#${p.id_paciente} - ${p.nombres} ${p.apellidos}` })));
      if (seleccionado) select.value = String(seleccionado);
    } catch (err) {
      console.error('Error al cargar pacientes para el selector:', err);
      llenarSelect(select, 'No se pudieron cargar los pacientes', []);
    }
  }

  async function actualizarMedicosPorSede(idSede, medicoSeleccionado) {
    const select = document.getElementById('cita-medico');
    if (!select) return;

    const consulta = ++numeroConsultaMedicos;

    if (!idSede) {
      llenarSelect(select, 'Seleccione una sede primero...', []);
      return;
    }
    llenarSelect(select, 'Cargando médicos de la sede...', []);

    try {
      const medicos = await API.get(API.url('/medicos', { sede: idSede }));
      if (consulta !== numeroConsultaMedicos) return; // se eligió otra sede mientras tanto
      if (medicos.length === 0) {
        llenarSelect(select, 'No hay médicos en esta sede', []);
        return;
      }
      llenarSelect(select, 'Seleccione el médico...',
        medicos.map((m) => ({ valor: m.id_medico, texto: `Dr(a). ${m.nombre} (${m.especialidad})` })));
      if (medicoSeleccionado) select.value = String(medicoSeleccionado);
    } catch (err) {
      if (consulta !== numeroConsultaMedicos) return;
      llenarSelect(select, 'Error al cargar médicos', []);
    }
  }

  /** Una cita PROGRAMADA no puede quedar en el pasado: se avisa en el propio campo (el servidor lo vuelve a validar). */
  function ajustarMinimoDeFecha() {
    const campo = document.getElementById('cita-fecha-hora');
    const estado = document.getElementById('cita-estado').value;
    const exigeFuturo = modo === 'reprogramar' || (modo === 'crear' && estado === 'PROGRAMADA');
    if (exigeFuturo) campo.min = new Date().toLocaleString('sv-SE',{timeZone:'America/Lima',hourCycle:'h23'}).slice(0,16).replace(' ','T');
    else campo.removeAttribute('min');
  }

  // ── Formulario y Stepper (Divulgación Progresiva) ──

  let pasoActual = 1;

  function irAPaso(paso) {
    pasoActual = paso;
    const pane1 = document.getElementById('pane-cita-1');
    const pane2 = document.getElementById('pane-cita-2');
    const ind1 = document.getElementById('step-ind-cita-1');
    const ind2 = document.getElementById('step-ind-cita-2');
    const line = document.getElementById('step-line-cita');
    const btnPrev = document.getElementById('btn-cita-prev');
    const btnNext = document.getElementById('btn-cita-next');
    const btnSubmit = document.getElementById('btn-submit-cita');

    if (!pane1 || !pane2) return;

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
    const paciente = document.getElementById('cita-paciente');
    const sede = document.getElementById('cita-sede');
    const medico = document.getElementById('cita-medico');

    return paciente.reportValidity() && sede.reportValidity() && medico.reportValidity();
  }

  function configurarFormulario({ titulo, textoBoton }) {
    document.getElementById('modal-cita-title').textContent = titulo;
    document.getElementById('btn-submit-cita').textContent = textoBoton;

    const soloCrear = modo === 'crear';
    document.getElementById('cita-paciente').disabled = !soloCrear; // el paciente no cambia al editar
    document.getElementById('cita-sede').disabled = !soloCrear;     // la sede no cambia: implicaría mover la cita de fragmento
    document.getElementById('cita-estado').disabled = !soloCrear;
    document.getElementById('grupo-cita-estado').hidden = !soloCrear; // al editar, el estado cambia con las acciones de la tabla
    irAPaso(1);
  }

  // ── Apertura del formulario ──

  function abrirCrear(seleccion = {}) {
    modo = 'crear';
    document.getElementById('form-cita').reset();
    document.getElementById('cita-id').value = '';
    configurarFormulario({ titulo: 'Agendar Cita Médica', textoBoton: 'Guardar Cita' });

    document.getElementById('cita-fecha-hora').value = seleccion.fecha ? aValorFormulario(seleccion.fecha) : maniana9AM();
    document.getElementById('cita-estado').value = 'PROGRAMADA';
    ajustarMinimoDeFecha();

    // Sede inicial: la que se está filtrando o, si no hay, la primera de la lista
    const selectSede = document.getElementById('cita-sede');
    selectSede.value = seleccion.sede || App.cuenta()?.id_sede || filtroSede || (selectSede.options[0] ? selectSede.options[0].value : '');

    poblarPacientesSelect();
    actualizarMedicosPorSede(selectSede.value, seleccion.medico);
    UI.openModal('modal-cita');
  }

  async function abrirEdicion(idCita) {
    try {
      const cita = await API.get(`/citas/${idCita}`);

      if (cita.estado === 'ATENDIDA') {
        UI.showToast('Cita cerrada', 'Las citas atendidas ya no se pueden editar.', 'info');
        return;
      }

      modo = cita.estado === 'CANCELADA' ? 'reprogramar' : 'editar';
      document.getElementById('form-cita').reset();
      document.getElementById('cita-id').value = cita.id_cita;
      configurarFormulario(modo === 'reprogramar'
        ? { titulo: `Reprogramar Cita #${cita.id_cita}`, textoBoton: 'Reprogramar Cita' }
        : { titulo: `Editar Cita #${cita.id_cita}`, textoBoton: 'Guardar Cambios' });

      document.getElementById('cita-sede').value = String(cita.id_sede);
      document.getElementById('cita-motivo').value = cita.motivo || '';
      document.getElementById('cita-fecha-hora').value = modo === 'reprogramar' ? maniana9AM() : aValorFormulario(cita.fecha_hora);
      ajustarMinimoDeFecha();

      await Promise.all([
        poblarPacientesSelect(cita.id_paciente),
        actualizarMedicosPorSede(cita.id_sede, cita.id_medico)
      ]);
      UI.openModal('modal-cita');
    } catch (err) {
      UI.showToast('Error', err.message || 'No se pudo cargar la cita.', 'error');
    }
  }

  // ── Guardado ──

  async function guardarCita(e) {
    e.preventDefault();
    const btnSubmit = document.getElementById('btn-submit-cita');
    if (btnSubmit.disabled) return;

    const id = document.getElementById('cita-id').value;
    const textoOriginal = btnSubmit.textContent;
    const valor = (campo) => document.getElementById(campo).value;

    const payload = {
      id_medico: Number(valor('cita-medico')),
      fecha_hora: aFechaBD(valor('cita-fecha-hora')),
      motivo: valor('cita-motivo')
    };
    if (modo === 'crear') {
      payload.id_paciente = Number(valor('cita-paciente'));
      payload.id_sede = Number(valor('cita-sede'));
      payload.estado = valor('cita-estado');
    } else if (modo === 'reprogramar') {
      payload.estado = 'PROGRAMADA';
    }

    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Guardando cita...';
    try {
      if (modo === 'crear') {
        const res = await API.post('/citas', payload);
        UI.showToast('Cita agendada', `Cita médica #${res.id_cita} agendada.`, 'success');
      } else {
        const res = await API.put(`/citas/${id}`, payload);
        if (res.cambios && res.cambios.length === 0) {
          UI.showToast('Sin cambios', `La cita #${id} ya tenía esos datos.`, 'info');
        } else {
          UI.showToast(modo === 'reprogramar' ? 'Cita reprogramada' : 'Cita actualizada', `Cita médica #${id} actualizada.`, 'success');
        }
      }

      UI.closeModal('modal-cita');
      await cargarCitas();
      refrescarOtrasVistas();
    } catch (err) {
      UI.showToast('No se pudo guardar la cita', err.message, 'error', 6000);
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = textoOriginal;
    }
  }

  function refrescarOtrasVistas() {
    App.recargarSiIniciada('dashboard');
    App.recargarSiIniciada('distribucion');
  }

  // ── Acciones de la tabla ──

  async function cambiarEstado(idCita, nuevoEstado) {
    try {
      await API.put(`/citas/${idCita}`, { estado: nuevoEstado });
      UI.showToast('Estado actualizado', `Cita #${idCita} marcada como ${nuevoEstado.toLowerCase()}.`, 'info');
      await cargarCitas();
      refrescarOtrasVistas();
    } catch (err) {
      UI.showToast('No se pudo cambiar el estado', err.message, 'error', 6000);
    }
  }

  // ── Inicio ──

  function init() {
    paginador = UI.paginador('paginacion-citas', (c) => `${c.fecha_hora}|${c.id_cita}`, cargarCitas);
    // 1. Pestañas de sede: un listener para todas (también las que se dibujen después)
    UI.delegar(document.getElementById('tabs-sede'), 'click', '.tab-sede', (e, tab) => seleccionarSede(tab.dataset.sede));
    if (typeof Sedes !== 'undefined') {
      dibujarPestanas(Sedes.todas());
      Sedes.alAplicar(dibujarPestanas);
    }

    // 2. Filtro por estado (en el servidor)
    const selectEstado = document.getElementById('select-filtro-estado-cita');
    if (selectEstado) {
      selectEstado.addEventListener('change', (e) => {
        filtroEstado = e.target.value;
        paginador.reiniciar();
        cargarCitas();
      });
    }

    // 3. Formulario: al cambiar la sede se recargan sus médicos; el estado define si la fecha debe ser futura
    const selectSedeModal = document.getElementById('cita-sede');
    if (selectSedeModal) selectSedeModal.addEventListener('change', (e) => actualizarMedicosPorSede(e.target.value));
    const selectEstadoModal = document.getElementById('cita-estado');
    if (selectEstadoModal) selectEstadoModal.addEventListener('change', ajustarMinimoDeFecha);

    // 4. Acciones de cada fila: un único listener (sin onclick en las filas)
    UI.delegar(document.getElementById('citas-table-body'), 'click', '[data-accion]', (e, boton) => {
      const id = Number(boton.dataset.id);
      switch (boton.dataset.accion) {
        case 'cancelar': cambiarEstado(id, 'CANCELADA'); break;
        case 'editar':
        case 'reprogramar': abrirEdicion(id); break;
      }
    });

    // 5. Botón Nueva Cita y formulario
    const btnNueva = document.getElementById('btn-nueva-cita');
    if (btnNueva) btnNueva.addEventListener('click', () => abrirCrear());
    const form = document.getElementById('form-cita');
    form.addEventListener('submit', guardarCita);
    UI.revelarPasoInvalido(form, irAPaso);

    // 6. Navegación del stepper de cita
    const btnNext = document.getElementById('btn-cita-next');
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        if (validarPaso1()) irAPaso(2);
      });
    }

    const btnPrev = document.getElementById('btn-cita-prev');
    if (btnPrev) {
      btnPrev.addEventListener('click', () => irAPaso(1));
    }

    const ind1 = document.getElementById('step-ind-cita-1');
    if (ind1) ind1.addEventListener('click', () => irAPaso(1));

    const ind2 = document.getElementById('step-ind-cita-2');
    if (ind2) {
      ind2.addEventListener('click', () => {
        if (validarPaso1()) irAPaso(2);
      });
    }

    cargarCitas();
  }

  return {
    init,
    abrirCrear,
    abrirEdicion,
    recargar: cargarCitas
  };
})();
