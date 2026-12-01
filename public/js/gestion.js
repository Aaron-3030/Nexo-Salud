const Gestion = (() => {
  const root = (vista) => document.getElementById('gestion-' + vista);
  const estados = [['','Todos'],['true','Activo'],['false','Inactivo']];
  const roles = [['administrador','Administrador'],['recepcion','Recepción'],['medico','Médico'],['supervisor','Supervisión']];
  const dias = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
  const patrones = {
    nombre: String.raw` *\p{L}[\p{L}\p{M}'’.\- ]*`,
    telefono: String.raw`(?=(?:[^0-9]*[0-9]){6})\+?[0-9 \(\)\-]+`,
    correo: String.raw`[^@\s]+@[^@\s]+\.[^@\s]+`,
    colegiatura: String.raw` *[a-zA-Z0-9]+(?:[\- ][a-zA-Z0-9]+)* *`
  };

  function campo(etiqueta, name, valor = '', opciones = {}) {
    const { tipo = 'text', obligatorio = false, max, lista, min, patron, digitos, ayuda } = opciones;
    const input = lista ? UI.html`<select class="form-control" name="${name}" ${obligatorio ? UI.raw('required') : ''}>
      ${lista.map(([id,texto]) => UI.html`<option value="${id}" ${String(id)===String(valor) ? UI.raw('selected') : ''}>${texto}</option>`)}
      </select>` : tipo === 'textarea'
      ? UI.html`<textarea class="form-control" name="${name}" maxlength="${max || 2000}" rows="3" ${obligatorio ? UI.raw('required') : ''}>${valor}</textarea>`
      : UI.html`<input class="form-control" name="${name}" type="${tipo}" value="${valor ?? ''}"
          ${max ? UI.html`maxlength="${max}"` : ''} ${min ? UI.html`minlength="${min}"` : ''}
          ${patron ? UI.html`pattern="${patron}"` : ''} ${digitos ? UI.raw('inputmode="numeric" data-solo-digitos') : ''}
          ${ayuda ? UI.html`title="${ayuda}"` : ''}
          ${obligatorio ? UI.raw('required') : ''}>`;
    return UI.html`<label class="gestion-campo">${etiqueta}${input}${ayuda ? UI.html`<small class="form-hint">${ayuda}</small>` : ''}</label>`;
  }

  const boton = (texto, accion, id = '') => UI.html`<button type="button" class="btn btn-secondary btn-sm" data-gestion="${accion}" data-id="${id}">${texto}</button>`;
  const aviso = () => UI.html`<p data-aviso class="gestion-aviso" role="status" aria-live="polite"></p>`;
  const acciones = (texto = 'Guardar') => UI.html`<div class="gestion-acciones"><button class="btn btn-primary" type="submit">${texto}</button>${boton('Cancelar','cancelar')}</div>`;
  const sedes = (todas = 'Todas las sedes') => [[ '', todas ],...Sedes.todas().map((s) => [s.id_sede,s.nombre])];
  const entrada = (form) => Object.fromEntries(new FormData(form));
  const hora = (min) => String(Math.floor(min/60)).padStart(2,'0') + ':' + String(min%60).padStart(2,'0');
  const minutos = (v) => /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(v)
    ? v.split(':').reduce((a,b) => a*60+Number(b),0) : null;
  const diaLima = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date());

  function tabla(cabeceras, filas) {
    if (!filas.length) return UI.html`<p class="empty-state">No hay registros para mostrar.</p>`;
    return UI.html`<div class="table-responsive" tabindex="0" aria-label="Resultados">
      <table class="data-table"><thead><tr>${cabeceras.map((t) => UI.html`<th scope="col">${t}</th>`)}</tr></thead>
      <tbody>${filas.map((fila) => UI.html`<tr>${fila.map((v) => UI.html`<td>${v}</td>`)}</tr>`)}</tbody></table></div>`;
  }

  function estado(activo) {
    return UI.html`<span class="badge-status ${activo ? 'atendida' : 'cancelada'}">${activo ? 'Activo' : 'Inactivo'}</span>`;
  }

  function barras(filas, etiqueta) {
    if (!filas.length) return '';
    const maximo = Math.max(1,...filas.map(([,valor]) => Number(valor)));
    return UI.html`<ul class="grafico-barras" aria-label="${etiqueta}">${filas.map(([nombre,valor]) => UI.html`
      <li><span>${nombre}</span><meter min="0" max="${maximo}" value="${valor}" aria-label="${nombre}"></meter>
        <strong>${valor}</strong></li>`)}</ul>`;
  }

  function error(contenedor, mensaje) {
    UI.render(contenedor, UI.html`<p role="alert" class="resultado error">${mensaje}</p>`);
  }

  async function enviar(form, accion, continuar) {
    const submit = form.querySelector('[type=submit]');
    const info = form.querySelector('[data-aviso]');
    submit.disabled = true;
    if (info) info.textContent = 'Guardando…';
    try {
      const resultado = await accion();
      if (info) info.textContent = 'Cambios guardados.';
      if (continuar) await continuar(resultado);
    } catch (e) {
      if (info) info.textContent = e.message;
    } finally {
      submit.disabled = false;
    }
  }

  return { root, campo, boton, aviso, acciones, sedes, estados, roles, dias, entrada, hora, minutos, diaLima, tabla, barras, estado, error, enviar, patrones };
})();
