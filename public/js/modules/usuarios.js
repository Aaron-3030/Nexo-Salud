const UsuariosModule = (() => {
  const G = Gestion;
  const panel = () => G.root('usuarios');
  let filas = [], filtro = {}, siguiente, paginas = [undefined], catalogo = [];
  const alcances = {
    administrador: 'Gestiona cuentas, profesionales, horarios y sedes. Consulta reportes y actividad.',
    recepcion: 'Gestiona fichas administrativas y citas de la sede asignada.',
    medico: 'Consulta su agenda y registra sus propias atenciones.',
    supervisor: 'Consulta reportes y actividad de las sedes.'
  };

  async function cargar() {
    const salida = panel().querySelector('[data-lista]');
    UI.render(salida, UI.html`<p class="empty-state">Cargando usuarios…</p>`);
    try {
      const datos = await API.get(API.url('/usuarios', { ...filtro, desde: paginas.at(-1) }));
      filas = datos.filas;
      siguiente = datos.siguiente;
      UI.render(salida, UI.html`${G.tabla(['Usuario','Rol y alcance','Estado','Acciones'], filas.map((u) => [
        UI.html`<strong>${u.nombre}</strong><br>${u.usuario}`,
        UI.html`<strong>${G.roles.find(([r]) => r===u.rol)?.[1]}</strong><span class="cuenta-alcance">${u.sede_nombre || 'Todas las sedes'}
          ${u.profesional_nombre ? UI.html`<br>${u.profesional_nombre}` : ''}</span>`,
        u.activo && u.profesional_activo===false ? UI.html`<span class="badge-status cancelada">Profesional inactivo</span>` : G.estado(u.activo),
        UI.html`<div class="gestion-acciones">${G.boton('Editar','editar',u.id_usuario)}
          ${u.activo && u.id_usuario!==App.cuenta().id_usuario ? G.boton('Restablecer contraseña','restablecer',u.id_usuario) : ''}</div>`
      ]))}
      <div class="gestion-acciones">${paginas.length>1 ? G.boton('Página anterior','anterior') : ''}${siguiente ? G.boton('Página siguiente','siguiente') : ''}</div>`);
    } catch (e) { G.error(salida,e.message); }
  }

  async function abrir(usuario = {}) {
    const editor = panel().querySelector('[data-editor]');
    try { catalogo = await API.get('/medicos'); } catch (e) { G.error(editor,e.message); return; }
    if (usuario.id_medico && !catalogo.some((m)=>m.id_medico===usuario.id_medico)) {
      catalogo.push({id_medico:usuario.id_medico,id_sede:usuario.id_sede,nombre:usuario.profesional_nombre});
    }
    UI.render(editor, UI.html`<div class="panel-card">
      <h3>${usuario.id_usuario ? 'Editar usuario' : 'Nuevo usuario'}</h3>
      <form data-form="usuario" data-id="${usuario.id_usuario || ''}">
        <div class="gestion-filtros">
        ${!usuario.id_usuario ? G.campo('Usuario','usuario','',{ obligatorio:true,max:32,min:3 }) : ''}
        ${G.campo('Nombre','nombre',usuario.nombre,{ obligatorio:true,max:100 })}
        ${!usuario.id_usuario ? G.campo('Contraseña inicial','clave','',{ tipo:'password',obligatorio:true,min:12,max:128 }) : ''}
        ${G.campo('Rol','rol',usuario.rol || 'recepcion',{ lista:G.roles,obligatorio:true })}
        ${G.campo('Sede','id_sede',usuario.id_sede,{ lista:G.sedes('Selecciona una sede') })}
        ${G.campo('Profesional asociado','id_medico',usuario.id_medico,{ lista:[['','Selecciona un profesional']] })}
        ${usuario.id_usuario ? G.campo('Estado','activo',String(usuario.activo),{ lista:G.estados.slice(1) }) : ''}
        </div><p class="page-caption" data-alcance></p>${G.aviso()}${G.acciones('Guardar cuenta')}
      </form></div>`);
    const form = editor.querySelector('form');
    limitarCampos(form, usuario.id_medico);
    editor.querySelector('input,select')?.focus();
  }

  function limitarCampos(form, actual = form.elements.id_medico.value) {
    const rol = form.elements.rol.value;
    form.querySelector('[data-alcance]').textContent = alcances[rol] || '';
    const sede = form.elements.id_sede;
    const medico = form.elements.id_medico;
    sede.closest('label').hidden = !['recepcion','medico'].includes(rol);
    sede.required = !sede.closest('label').hidden;
    medico.closest('label').hidden = rol !== 'medico';
    medico.required = rol === 'medico';
    medico.replaceChildren(new Option('Selecciona un profesional',''),
      ...catalogo.filter((m) => String(m.id_sede)===sede.value).map((m) => new Option(m.nombre,m.id_medico)));
    medico.value = actual || '';
  }

  function init() {
    UI.render(panel(), UI.html`<div class="panel-card">
      <form class="gestion-filtros" data-form="filtro">
        ${G.campo('Buscar usuario','q','',{ max:100 })}
        ${G.campo('Rol','rol','',{ lista:[['','Todos'],...G.roles] })}
        ${G.campo('Estado','activo','',{ lista:G.estados })}
        <button class="btn btn-secondary" type="submit">Filtrar</button>${G.boton('Nuevo usuario','nuevo')}
      </form><div data-lista aria-live="polite"></div>
      </div><div data-editor></div>`);
    panel().addEventListener('change', (e) => {
      if (e.target.form?.dataset.form==='usuario' && ['rol','id_sede'].includes(e.target.name)) limitarCampos(e.target.form);
    });
    panel().addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const datos = G.entrada(form);
      if (form.dataset.form==='filtro') { filtro=datos; paginas=[undefined]; return cargar(); }
      const id = form.dataset.id;
      if (datos.activo) datos.activo=datos.activo==='true';
      const enviar = () => form.dataset.form==='clave' ? API.put('/usuarios/'+id+'/clave',datos)
        : id ? API.put('/usuarios/'+id,datos) : API.post('/usuarios',datos);
      return G.enviar(form,enviar,async () => {
        UI.render(panel().querySelector('[data-editor]'),'');
        UI.showToast('Cambios guardados','Se actualizó la cuenta.','success');
        await cargar();
      });
    });
    UI.delegar(panel(),'click','[data-gestion]',(_,btn) => {
      const id = Number(btn.dataset.id);
      if (btn.dataset.gestion==='nuevo') abrir();
      if (btn.dataset.gestion==='editar') abrir(filas.find((u) => u.id_usuario===id));
      if (btn.dataset.gestion==='cancelar') UI.render(panel().querySelector('[data-editor]'),'');
      if (btn.dataset.gestion==='siguiente') { paginas.push(siguiente); cargar(); }
      if (btn.dataset.gestion==='anterior') { paginas.pop(); cargar(); }
      if (btn.dataset.gestion==='restablecer') {
        UI.render(panel().querySelector('[data-editor]'),UI.html`<div class="panel-card"><h3>Restablecer contraseña</h3>
          <form data-form="clave" data-id="${id}">${G.campo('Nueva contraseña','nueva','',{ tipo:'password',obligatorio:true,min:12,max:128 })}
          ${G.aviso()}${G.acciones()}</form></div>`);
      }
    });
    return cargar();
  }
  return { init, recargar:cargar };
})();

const CuentaModule = (() => {
  const G = Gestion;
  function init() {
    const raiz = G.root('cuenta');
    UI.render(raiz,UI.html`<div class="panel-card cuenta-formulario"><h3>Cambiar contraseña</h3>
      <p class="page-caption">${App.cuenta().nombre} · ${G.roles.find(([r])=>r===App.cuenta().rol)?.[1]}</p>
      <form><div class="gestion-filtros">
      ${G.campo('Contraseña actual','actual','',{ tipo:'password',obligatorio:true,max:128 })}
      ${G.campo('Nueva contraseña','nueva','',{ tipo:'password',obligatorio:true,min:12,max:128 })}
      </div>${G.aviso()}<button class="btn btn-primary" type="submit">Cambiar contraseña</button></form></div>`);
    raiz.querySelector('form').addEventListener('submit',(e) => {
      e.preventDefault();
      return G.enviar(e.currentTarget,() => API.put('/usuarios/mi-clave',G.entrada(e.currentTarget)),
        () => window.location.replace('/login'));
    });
  }
  return { init,recargar:() => {} };
})();
