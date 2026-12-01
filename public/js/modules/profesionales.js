const ProfesionalesModule = (() => {
  const G = Gestion;
  const panel = () => G.root('profesionales');
  const salida = () => panel().querySelector('[data-lista]');
  const editor = () => panel().querySelector('[data-editor]');
  let ficha, horarios = [], especiales = [], medicos = [], filtro = {}, modo = 'medicos', siguiente, paginas = [undefined];

  const opciones = () => [['','Selecciona una especialidad'],...especiales.map((e) => [e.id_especialidad,e.nombre])];
  const guardado = async () => { UI.render(editor(),''); await cargar(); UI.showToast('Cambios guardados','El registro se actualizó.','success'); };
  const formulario = (titulo,tipo,campos,id = '',subid = '') => UI.html`<div class="panel-card">
    <h3>${titulo}</h3><form data-form="${tipo}" data-id="${id}" data-subid="${subid}">
      <div class="gestion-filtros">${campos}</div>${G.aviso()}${G.acciones()}</form></div>`;

  async function cargar() {
    panel().querySelectorAll('[data-catalogo] [data-gestion]').forEach((boton)=>{
      boton.setAttribute('aria-pressed',String(boton.dataset.gestion==='vista-'+modo));
    });
    UI.render(salida(),UI.html`<p class="empty-state">Cargando…</p>`);
    try {
      especiales = await API.get('/especialidades');
      if (modo==='sedes') {
        const sedes=await Sedes.cargar(true);
        return UI.render(salida(),G.tabla(['Sede','Región','Acciones'],sedes.map((s) => [s.nombre,s.region,G.boton('Editar','editar-sede',s.id_sede)])));
      }
      if (modo==='especialidades') {
        return UI.render(salida(),UI.html`<div class="gestion-acciones">${G.boton('Nueva especialidad','nueva-especialidad')}</div>
          ${G.tabla(['Especialidad','Profesionales','Estado','Acciones'],especiales.map((e) => [
            e.nombre,e.medicos,G.estado(e.activa),
            UI.html`<div class="gestion-acciones">${G.boton('Editar','editar-especialidad',e.id_especialidad)}
              ${G.boton('Ver profesionales','ver-especialidad',e.id_especialidad)}</div>`
          ]))}`);
      }
      const r = await API.get(API.url('/profesionales',{ ...filtro,desde:paginas.at(-1) }));
      medicos = r.filas;
      siguiente = r.siguiente;
      UI.render(salida(),UI.html`
        <form class="gestion-filtros" data-form="filtro">
          ${G.campo('Nombre, DNI o colegiatura','q',filtro.q,{ max:160 })}
          ${G.campo('Especialidad','especialidad',filtro.especialidad,{ lista:[['','Todas'],...opciones().slice(1)] })}
          ${G.campo('Sede','sede',filtro.sede,{ lista:G.sedes() })}
          ${G.campo('Estado','activo',filtro.activo,{ lista:G.estados })}
          <button class="btn btn-secondary" type="submit">Filtrar</button>${G.boton('Nuevo profesional','nuevo')}
        </form>
        ${G.tabla(['Profesional','Especialidad','Sede','Estado','Acciones'], medicos.map((m) => [
          UI.html`<strong>${m.nombres} ${m.apellidos}</strong>`,m.especialidad,m.sede_nombre,G.estado(m.activo),
          UI.html`<div class="gestion-acciones">${G.boton('Editar','editar',m.id_medico)}
            ${G.boton('Horarios y citas','horarios',m.id_medico)}</div>`
        ]))}
        <div class="gestion-acciones">${paginas.length>1 ? G.boton('Página anterior','anterior') : ''}${siguiente ? G.boton('Página siguiente','siguiente') : ''}</div>`);
    } catch(e) { G.error(salida(),e.message); }
  }

  function editar(m = {}) {
    UI.render(editor(),formulario(m.id_medico ? 'Editar profesional' : 'Nuevo profesional','medico',UI.html`
      ${G.campo('Nombres','nombres',m.nombres,{ obligatorio:true,max:80,patron:G.patrones.nombre })}
      ${G.campo('Apellidos','apellidos',m.apellidos,{ obligatorio:true,max:80,patron:G.patrones.nombre })}
      ${G.campo('DNI','dni',m.dni,{ obligatorio:!m.id_medico || Boolean(m.dni),max:8,digitos:true,patron:'[0-9]{8}',ayuda:'Escribe 8 dígitos.' })}
      ${G.campo('Colegiatura','colegiatura',m.colegiatura,{ max:24,patron:G.patrones.colegiatura })}
      ${G.campo('Teléfono','telefono',m.telefono,{ tipo:'tel',max:15,patron:G.patrones.telefono })}
      ${G.campo('Correo','correo',m.correo,{ tipo:'email',max:100,patron:G.patrones.correo })}
      ${G.campo('Sede','id_sede',m.id_sede,{ lista:G.sedes('Selecciona una sede'),obligatorio:true })}
      ${G.campo('Especialidad','id_especialidad',m.id_especialidad,{ lista:opciones(),obligatorio:true })}
      ${G.campo('Estado','activo',m.activo===false ? 'false' : 'true',{ lista:G.estados.slice(1) })}
    `,m.id_medico));
    editor().querySelector('input').focus();
  }

  function especialidad(e = {}) {
    UI.render(editor(),formulario(e.id_especialidad ? 'Editar especialidad' : 'Nueva especialidad','especialidad',UI.html`
      ${G.campo('Nombre','nombre',e.nombre,{ obligatorio:true,max:60 })}
      ${G.campo('Estado','activa',e.activa===false ? 'false' : 'true',{ lista:G.estados.slice(1) })}
      `,e.id_especialidad));
    editor().querySelector('input').focus();
  }

  async function cargarFicha(m) {
    if (!m) return;
    ficha=m;
    UI.render(editor(),UI.html`<p class="empty-state">Cargando horarios y citas…</p>`);
    try {
      const base='/profesionales/'+m.id_medico;
      let citas;
      [horarios,citas]=await Promise.all([API.get(base+'/horarios'),API.get(base+'/citas')]);
      UI.render(editor(),UI.html`<div class="panel-card"><h3>${m.nombres} ${m.apellidos}</h3>
        <p class="page-caption">${m.sede_nombre} · ${m.especialidad}</p>
        <div class="gestion-acciones">${G.boton('Añadir horario','nuevo-horario')}${G.boton('Cerrar','cancelar')}</div>
        ${G.tabla(['Día','Horario','Duración','Estado','Acciones'],horarios.map((h) => [
          G.dias[h.dia-1],G.hora(h.inicio_min)+' a '+G.hora(h.fin_min),h.intervalo_min+' min',
          G.estado(h.activo),G.boton('Editar','editar-horario',h.id_horario)
        ]))}
        <details class="gestion-detalle"><summary>Ver citas asociadas</summary>
          ${G.tabla(['Cita','Fecha y hora','Estado'],citas.map((c) => [c.id_cita,UI.formatDateTime(c.fecha_hora),UI.getEstadoBadge(c.estado)]))}
        </details>
        <form data-form="disponibilidad" class="gestion-filtros">
          ${G.campo('Consultar disponibilidad','fecha',G.diaLima(),{ tipo:'date',obligatorio:true })}
          <button class="btn btn-secondary" type="submit">Ver horas libres</button>
        </form><div data-disponibilidad aria-live="polite"></div><div data-horario></div></div>`);
      editor().scrollIntoView({ block:'nearest' });
    } catch(e) { G.error(editor(),e.message); }
  }

  function horario(h = {}) {
    const destino=editor().querySelector('[data-horario]');
    UI.render(destino,formulario(h.id_horario ? 'Editar horario' : 'Nuevo horario','horario',UI.html`
      ${G.campo('Día','dia',h.dia||1,{ lista:G.dias.map((d,i) => [i+1,d]) })}
      ${G.campo('Inicio (HH:MM)','inicio',G.hora(h.inicio_min??480),{ obligatorio:true,max:5 })}
      ${G.campo('Fin (HH:MM)','fin',G.hora(h.fin_min??1080),{ obligatorio:true,max:5 })}
      ${G.campo('Minutos por cita','intervalo_min',h.intervalo_min||30,{ lista:[15,20,30,45,60].map((x) => [x,x+' min']) })}
      ${G.campo('Estado','activo',h.activo===false?'false':'true',{ lista:G.estados.slice(1) })}
      `,ficha.id_medico,h.id_horario));
    destino.querySelector('select').focus();
  }

  function init() {
    UI.render(panel(),UI.html`<div class="panel-card">
      <div class="gestion-acciones" data-catalogo role="group" aria-label="Catálogos">
        ${G.boton('Profesionales','vista-medicos')}${G.boton('Especialidades','vista-especialidades')}
        ${G.boton('Sedes','vista-sedes')}
      </div><div data-lista aria-live="polite"></div></div><div data-editor></div>`);
    panel().addEventListener('submit',async (e) => {
      e.preventDefault();
      const form=e.target,d=G.entrada(form),id=form.dataset.id,subid=form.dataset.subid;
      if (form.dataset.form==='filtro') { filtro=d; paginas=[undefined]; return cargar(); }
      if (form.dataset.form==='disponibilidad') {
        const salida=editor().querySelector('[data-disponibilidad]');
        try {
          const libres=await API.get(API.url('/profesionales/'+ficha.id_medico+'/disponibilidad',d));
          UI.render(salida,libres.length ? UI.html`<p>${libres.map((h) => h.fecha_hora.slice(11,16)).join(' · ')}</p>`
            : UI.html`<p>No hay horas libres para esta fecha.</p>`);
        } catch(error) { G.error(salida,error.message); }
        return;
      }
      if (d.activo) d.activo=d.activo==='true';
      if (d.activa) d.activa=d.activa==='true';
      let ruta=form.dataset.form==='especialidad' ? '/especialidades' : '/profesionales';
      if (form.dataset.form==='sede') ruta='/sedes';
      if (form.dataset.form==='horario') {
        ruta+='/'+id+'/horarios';
        d.dia=Number(d.dia);
        d.inicio_min=G.minutos(d.inicio);
        d.fin_min=G.minutos(d.fin);
        d.intervalo_min=Number(d.intervalo_min);
        return G.enviar(form,() => subid ? API.put(ruta+'/'+subid,d) : API.post(ruta,d),() => cargarFicha(ficha));
      }
      return G.enviar(form,() => id ? API.put(ruta+'/'+id,d) : API.post(ruta,d),guardado);
    });
    UI.delegar(panel(),'click','[data-gestion]',(_,b) => {
      const id=Number(b.dataset.id);
      switch(b.dataset.gestion) {
        case 'vista-medicos': case 'vista-especialidades': case 'vista-sedes':
          modo=b.dataset.gestion.slice(6); UI.render(editor(),''); cargar(); break;
        case 'siguiente': paginas.push(siguiente); cargar(); break;
        case 'anterior': paginas.pop(); cargar(); break;
        case 'nuevo': editar(); break;
        case 'editar': editar(medicos.find((m) => m.id_medico===id)); break;
        case 'nueva-especialidad': especialidad(); break;
        case 'editar-especialidad': especialidad(especiales.find((x) => x.id_especialidad===id)); break;
        case 'editar-sede': {
          const s=Sedes.todas().find((x) => x.id_sede===id);
          UI.render(editor(),formulario('Editar sede','sede',UI.html`
            ${G.campo('Nombre','nombre',s.nombre,{ obligatorio:true,max:60 })}
            ${G.campo('Región','region',s.region,{ obligatorio:true,max:40 })}`,id));
          break;
        }
        case 'ver-especialidad': modo='medicos'; filtro={especialidad:id}; paginas=[undefined]; cargar(); break;
        case 'horarios': cargarFicha(medicos.find((m) => m.id_medico===id)); break;
        case 'nuevo-horario': horario(); break;
        case 'editar-horario': horario(horarios.find((h) => h.id_horario===id)); break;
        case 'cancelar': if (b.closest('[data-horario]')) UI.render(b.closest('[data-horario]'),''); else UI.render(editor(),''); break;
      }
    });
    return cargar();
  }
  return { init,recargar:cargar };
})();
