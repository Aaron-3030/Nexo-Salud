const DashboardModule = (() => {
  const G = Gestion;
  const panel = () => G.root('dashboard');
  let agenda = [];
  const ir = (texto, destino) => UI.html`<button type="button" class="btn btn-secondary" data-navegar="${destino}">${texto}</button>`;
  const metricas = (cifras) => UI.html`<dl class="inicio-metricas">${cifras.map(([etiqueta, valor]) => UI.html`
    <div><dt>${etiqueta}</dt><dd>${valor}</dd></div>`)}</dl>`;

  function actividad(filas) {
    return UI.html`<section class="panel-card inicio-actividad">
      <div class="panel-header"><h3>Actividad reciente</h3>${ir('Ver registro','actividad')}</div>
      ${filas.length ? UI.html`<ul class="inicio-registros">${filas.map((fila) => UI.html`<li>
        <strong>${fila.entidad} · ${fila.actividad}</strong>
        <span>${fila.responsable || 'Sistema'}${fila.sede ? ' · '+fila.sede : ''} · ${UI.formatInstantLima(fila.fecha)}</span>
      </li>`)}</ul>` : UI.html`<p class="empty-state">Aún no hay operaciones registradas.</p>`}
    </section>`;
  }

  function agendaPanel(filas, medico) {
    return UI.html`<section class="panel-card">
      <div class="panel-header"><h3>Citas de hoy</h3>${ir('Abrir calendario','agenda')}</div>
      ${filas.length ? UI.html`<ol class="inicio-registros">${filas.map((c) => UI.html`<li class="inicio-cita">
        <div><strong>${c.paciente}</strong><span>${UI.formatDateTime(c.fecha_hora)}${medico ? '' : ' · '+c.medico}</span></div>
        <div class="inicio-cita-accion">${UI.getEstadoBadge(c.estado)}
          ${medico && c.puede_atender ? G.boton('Registrar atención','atender-inicio',c.id_cita) : ''}
        </div></li>`)}</ol>` : UI.html`<p class="empty-state">No hay citas para mostrar. Puedes revisar otra fecha en el calendario.</p>`}
    </section>`;
  }

  function vistaOperativa(datos, medico) {
    const siguiente = datos.proxima_cita;
    return UI.html`${metricas(medico
      ? [['Citas de hoy',datos.hoy_total],['Pacientes pendientes hoy',datos.pacientes_pendientes],['Atenciones registradas hoy',datos.atenciones_registradas]]
      : [['Pendientes hoy',datos.hoy_programadas],['Atendidas hoy',datos.hoy_atendidas],['Canceladas hoy',datos.hoy_canceladas],
        ['Profesionales con horario',datos.medicos-datos.sin_horario]])}
      <div class="inicio-columnas">
        ${agendaPanel(agenda,medico)}
        <div class="inicio-lateral">
          <section class="panel-card"><h3>${medico ? 'Próxima atención' : 'Próxima cita pendiente'}</h3>
            ${siguiente ? UI.html`<p class="inicio-destacado">${siguiente.paciente}</p><p>
              ${siguiente.fecha_hora.slice(0,10)===datos.fecha ? 'Hoy · ' : ''}${UI.formatDateTime(siguiente.fecha_hora)}</p>`
              : UI.html`<p>No hay citas futuras programadas en tu agenda.</p>`}
          </section>
          <section class="panel-card"><h3>Accesos rápidos</h3><div class="inicio-acciones">
            ${medico ? ir('Consultar historial','historial') : UI.html`
              ${G.boton('Registrar paciente','nuevo-paciente')}${G.boton('Programar cita','nueva-cita')}`}
            ${ir('Consultar calendario','agenda')}
          </div></section>
        </div>
      </div>`;
  }

  function vistaGestion(datos, admin) {
    const atendidas = datos.por_sede.reduce((total,s) => total+s.atendidas,0);
    const canceladas = datos.por_sede.reduce((total,s) => total+s.canceladas,0);
    return UI.html`${metricas(admin
      ? [['Citas de hoy',datos.hoy_total],['Profesionales activos',datos.medicos],['Pacientes registrados',datos.pacientes],['Sedes registradas',datos.sedes]]
      : [['Citas de hoy',datos.hoy_total],['Atendidas en 30 días',atendidas],['Canceladas en 30 días',canceladas],['Sedes registradas',datos.sedes]])}
      <div class="inicio-columnas">
        <div class="inicio-lateral">
          <section class="panel-card"><h3>Atención por sede</h3><p class="page-caption">Últimos 30 días, incluido hoy.</p>
            ${G.barras(datos.por_sede.map((s) => [s.nombre,s.total]),'Citas por sede')}
            ${G.tabla(['Sede','Atendidas','Canceladas'],datos.por_sede.map((s)=>[s.nombre,s.atendidas,s.canceladas]))}
          </section>
          ${!admin ? UI.html`<section class="panel-card"><h3>Citas de los últimos siete días</h3>
            ${G.barras(datos.tendencia.map((d)=>[UI.formatDate(d.fecha),d.total]),'Citas por día')}</section>` : ''}
        </div>
        <div class="inicio-lateral">
          ${admin ? UI.html`<section class="panel-card"><h3>Configuración de horarios</h3>
            <p>${datos.sin_horario ? datos.sin_horario+' profesionales activos sin horario.' : 'Todos los profesionales activos tienen horario.'}</p>
            ${ir('Gestionar profesionales','profesionales')}
          </section>` : ''}
          ${actividad(datos.actividad_reciente)}
          <section class="panel-card"><h3>Accesos rápidos</h3><div class="inicio-acciones">
            ${admin ? UI.html`${ir('Usuarios y permisos','usuarios')}${ir('Profesionales y sedes','profesionales')}` : ''}
            ${ir('Abrir reportes','reportes')}
          </div></section>
        </div>
      </div>`;
  }

  async function cargar() {
    const cuenta = App.cuenta();
    if (!cuenta) return;
    document.getElementById('inicio-titulo').textContent = 'Hola, '+cuenta.nombre;
    UI.render(panel(),UI.html`<p class="empty-state">Cargando tu resumen…</p>`);
    try {
      const datos = await API.get('/reportes/resumen');
      const fecha = document.getElementById('inicio-fecha');
      fecha.dateTime = datos.fecha;
      fecha.textContent = new Intl.DateTimeFormat('es-PE',{dateStyle:'full',timeZone:'UTC'}).format(new Date(datos.fecha+'T12:00:00Z'));
      document.getElementById('inicio-contexto').textContent = [datos.profesional,datos.especialidad,datos.sede].filter(Boolean).join(' · ')
        || G.roles.find(([r]) => r===cuenta.rol)?.[1];
      agenda = datos.agenda || [];
      UI.render(panel(),datos.agenda ? vistaOperativa(datos,cuenta.rol==='medico') : vistaGestion(datos,cuenta.rol==='administrador'));
    } catch (error) {
      UI.render(panel(),UI.html`<p role="alert" class="resultado error">${error.message}</p>${G.boton('Volver a cargar','reintentar-inicio')}`);
    }
  }

  function init() {
    UI.delegar(panel(),'click','[data-gestion]',(_,boton) => {
      switch (boton.dataset.gestion) {
        case 'nuevo-paciente': App.navegar('pacientes'); PacientesModule.abrirCrear(); break;
        case 'nueva-cita': App.navegar('citas'); CitasModule.abrirCrear(); break;
        case 'atender-inicio': {
          const cita=agenda.find((c)=>c.id_cita===Number(boton.dataset.id) && c.puede_atender);
          if (cita) HistorialModule.nueva(cita);
          break;
        }
        case 'reintentar-inicio': cargar(); break;
      }
    });
    return cargar();
  }
  return {init,recargar:cargar};
})();
