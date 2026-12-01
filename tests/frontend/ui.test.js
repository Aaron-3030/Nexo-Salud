// Funciones de interfaz del frontend (public/js/ui.js): escape de HTML, fechas e insignias.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { crearEntorno, Element } = require('../helpers/frontend');

const { UI } = crearEntorno();
const MALICIOSO = '<img src=x onerror="alert(1)">';

describe('UI.esc', () => {
  it('escapa & < > " \' y `', () => assert.equal(UI.esc('&<>"\'`'), '&amp;&lt;&gt;&quot;&#39;&#96;'));
  it('null y undefined dan texto vacío; el cero se conserva', () => {
    assert.equal(UI.esc(null), ''); assert.equal(UI.esc(undefined), ''); assert.equal(UI.esc(0), '0');
  });
});

describe('UI.html (plantilla que escapa)', () => {
  it('escapa los valores en contenido y en atributos', () => {
    assert.equal(String(UI.html`<td title="${'"><script>1</script>'}">${MALICIOSO}</td>`),
      '<td title="&quot;&gt;&lt;script&gt;1&lt;/script&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</td>');
  });
  it('no vuelve a escapar un fragmento seguro anidado', () => {
    const filas = [1, 2].map((n) => UI.html`<li>${MALICIOSO}${n}</li>`);
    assert.equal(String(UI.html`<ul>${filas}</ul>`),
      '<ul><li>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;1</li><li>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;2</li></ul>');
  });
  it('escapa cada cadena de un arreglo', () => assert.equal(String(UI.html`<p>${['<i>', '<b>']}</p>`), '<p>&lt;i&gt;&lt;b&gt;</p>'));
  it('UI.raw marca un fragmento como seguro (solo para HTML propio)', () => assert.equal(String(UI.html`<p>${UI.raw('<b>ok</b>')}</p>`), '<p><b>ok</b></p>'));
});

describe('UI.render', () => {
  it('un texto suelto se muestra como texto, no como HTML', () => {
    const el = new Element(); UI.render(el, '<b>x</b>');
    assert.equal(el.textContent, '<b>x</b>'); assert.equal(el.innerHTML, undefined);
  });
  it('un fragmento creado con UI.html sí se inserta como HTML', () => {
    const el = new Element(); UI.render(el, UI.html`<b>${'<i>'}</b>`);
    assert.equal(el.innerHTML, '<b>&lt;i&gt;</b>');
  });
  it('tolera un elemento nulo', () => assert.doesNotThrow(() => UI.render(null, 'x')));
});

describe('UI.delegar', () => {
  it('atiende elementos existentes y creados después con un solo listener', () => {
    let escuchador; const raiz = new Element({ addEventListener: (evento, f) => { escuchador = f; }, contains: () => true });
    const llamadas = [];
    UI.delegar(raiz, 'click', '.x', (e, el) => llamadas.push(el.id));
    const crear = (id, coincide) => new Element({ id, coincide: (sel) => coincide && sel === '.x' });
    escuchador({ target: crear('a', true) }); escuchador({ target: crear('b', false) }); escuchador({ target: crear('c', true) });
    assert.deepEqual(llamadas, ['a', 'c']);
  });
  it('ignora eventos cuyo destino no es un elemento y raíces nulas', () => {
    let escuchador; const raiz = new Element({ addEventListener: (e, f) => { escuchador = f; }, contains: () => true });
    UI.delegar(raiz, 'click', '.x', () => assert.fail('no debía llamarse'));
    escuchador({ target: {} });
    assert.doesNotThrow(() => UI.delegar(null, 'click', '.x', () => {}));
  });
});

describe('fechas', () => {
  it('formatDate', () => {
    assert.equal(UI.formatDate('2026-12-14'), '14/12/2026'); assert.equal(UI.formatDate('2026-12-14T00:00:00.000Z'), '14/12/2026');
    assert.equal(UI.formatDate(null), '-'); assert.equal(UI.formatDate(''), '-'); assert.equal(UI.formatDate('texto raro'), 'texto raro');
  });
  it('formatDateTime interpreta el TEXTO (sin new Date: no depende del navegador ni de la zona horaria)', () => {
    assert.equal(UI.formatDateTime('2026-12-14 10:30:00'), '14/12/2026 10:30');
    assert.equal(UI.formatDateTime('2026-12-14T09:05:59'), '14/12/2026 09:05');
    assert.equal(UI.formatDateTime(null), '-'); assert.equal(UI.formatDateTime('texto raro'), 'texto raro');
  });

  it('formatea un evento de auditoría en la fecha y hora de Lima', () => {
    assert.match(UI.formatInstantLima('2026-11-30T02:05:00Z'), /29\/11\/26.*21:05/);
    assert.equal(UI.formatInstantLima('sin fecha'),'—');
  });
  it('devuelven texto plano: lo escapa UI.html al insertarlo', () => {
    assert.equal(UI.formatDate('<img>'), '<img>');
    assert.equal(String(UI.html`<td>${UI.formatDate('<img>')}</td>`), '<td>&lt;img&gt;</td>');
  });
  it('hoyISO y fechaHoraLocal usan la hora LOCAL', () => {
    assert.equal(UI.hoyISO(new Date(2026, 11, 4)), '2026-12-04');
    assert.equal(UI.fechaHoraLocal(new Date(2026, 11, 14, 9, 5)), '2026-12-14T09:05');
    assert.equal(UI.fechaHoraLocal(new Date(2026, 0, 1, 0, 0)), '2026-01-01T00:00');
  });
});

describe('UI.paginador', () => {
  it('avanza por cursor, vuelve a la página anterior y recupera una página vacía', () => {
    const { UI: interfaz, elementos } = crearEntorno();
    const boton = () => ({ addEventListener(_evento, accion) { this.activar = accion; } });
    const anterior = boton();
    const siguiente = boton();
    const etiqueta = {};
    const controles = {
      '[data-pagina-anterior]': anterior,
      '[data-pagina-siguiente]': siguiente,
      '[data-pagina-etiqueta]': etiqueta
    };
    elementos.paginas = { querySelector: (selector) => controles[selector] };
    let consultas = 0;
    const paginas = interfaz.paginador('paginas', (fila) => fila.id, () => { consultas += 1; });
    assert.equal(paginas.iniciarCarga().limit, 26);
    assert.equal(paginas.recibir(Array.from({ length: 26 }, (_, i) => ({ id: i + 1 }))).length, 25);
    assert.equal(anterior.disabled, true);
    assert.equal(siguiente.disabled, false);
    siguiente.activar();
    assert.equal(paginas.iniciarCarga().cursor, 25);
    paginas.recibir([{ id: 26 }]);
    assert.equal(etiqueta.textContent, 'Página 2');
    assert.equal(siguiente.disabled, true);
    anterior.activar();
    assert.equal(paginas.iniciarCarga().cursor, undefined);
    paginas.recibir(Array.from({ length: 26 }, (_, i) => ({ id: i + 1 })));
    siguiente.activar();
    assert.equal(paginas.recibir([]), null);
    assert.equal(paginas.iniciarCarga().cursor, undefined);
    assert.equal(consultas, 4);
  });
});

describe('campos de DNI', () => {
  it('bloquea letras y pegados inválidos sin recortar documentos', () => {
    const { UI: interfaz, Element, document } = crearEntorno();
    const eventos = {};
    document.addEventListener = (evento, funcion) => { eventos[evento] = funcion; };
    interfaz.prepararCamposNumericos();
    const target = new Element({ matches: () => true, value: '0123', selectionStart: 0, selectionEnd: 4, maxLength: 8 });
    const bloquea = (evento, texto) => {
      let detenido = false;
      eventos[evento]({target,data:texto,clipboardData:{getData:() => texto},preventDefault:() => { detenido = true; }});
      return detenido;
    };
    assert.equal(bloquea('beforeinput','A'),true);
    assert.equal(bloquea('beforeinput','0'),false);
    assert.equal(bloquea('paste','012345678'),true);
    assert.equal(bloquea('paste','0123A567'),true);
    assert.equal(bloquea('paste','01234567'),false);
    assert.equal(bloquea('drop','01234567'),true);
    target.value = '0123B567';
    eventos.input({target});
    assert.equal(target.value,'');
  });
});

describe('insignias e iconos', () => {
  it('la insignia de sede usa el nombre corto y el color de su sede', () => {
    assert.equal(String(UI.getSedeBadge(2, 'Sede Lima')), '<span class="badge-sede lima">Lima</span>');
    assert.equal(String(UI.getSedeBadge(1)), '<span class="badge-sede ica">Ica</span>');
  });
  it('una sede sin color propio usa "sede-otra"; sin datos muestra "Sede N"', () => {
    assert.match(String(UI.getSedeBadge(4, 'Sede Cusco')), /badge-sede sede-otra">Cusco</);
    assert.match(String(UI.getSedeBadge(9)), /Sede 9</);
  });
  it('el nombre de la sede se escapa', () => {
    const html = String(UI.getSedeBadge(1, MALICIOSO));
    assert.ok(!html.includes('<img')); assert.ok(html.includes('&lt;img'));
  });
  it('la insignia de estado escapa el valor y reconoce los tres estados', () => {
    assert.match(String(UI.getEstadoBadge('ATENDIDA')), /badge-status atendida">Atendida</);
    assert.match(String(UI.getEstadoBadge('cancelada')), /badge-status cancelada">Cancelada</);
    assert.match(String(UI.getEstadoBadge()), /badge-status programada">Programada</);
    assert.ok(!String(UI.getEstadoBadge('</span><img src=x>')).includes('<img'));
  });
  it('los iconos son trazos SVG propios; uno desconocido sale vacío', () => {
    for (const nombre of ['editar', 'eliminar', 'atender', 'cancelar', 'reprogramar']) assert.match(String(UI.icono(nombre)), /^<svg [^>]*aria-hidden="true">.+<\/svg>$/);
    assert.match(String(UI.icono('inexistente')), /<\/svg>$/);
  });
});
