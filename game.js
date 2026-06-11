/* ==========================================================================
   OyeRobot · SILABOS — motor del juego
   Imperativos + preposiciones de lugar guiando a un robot por voz.
   Niveles infinitos generados proceduralmente y validados con BFS.
   ========================================================================== */
'use strict';

/* ---------- Datos ---------- */
const OBJETOS = [
  { id:'manzana',  nombre:'la manzana',  corto:'manzana',  emoji:'🍎', gen:'f' },
  { id:'llave',    nombre:'la llave',    corto:'llave',    emoji:'🔑', gen:'f' },
  { id:'libro',    nombre:'el libro',    corto:'libro',    emoji:'📕', gen:'m' },
  { id:'balon',    nombre:'el balón',    corto:'balon',    emoji:'⚽', gen:'m' },
  { id:'flor',     nombre:'la flor',     corto:'flor',     emoji:'🌸', gen:'f' },
  { id:'regalo',   nombre:'el regalo',   corto:'regalo',   emoji:'🎁', gen:'m' },
  { id:'taza',     nombre:'la taza',     corto:'taza',     emoji:'☕', gen:'f' },
  { id:'guitarra', nombre:'la guitarra', corto:'guitarra', emoji:'🎸', gen:'f' },
  { id:'reloj',    nombre:'el reloj',    corto:'reloj',    emoji:'⌚', gen:'m' },
  { id:'sombrero', nombre:'el sombrero', corto:'sombrero', emoji:'🎩', gen:'m' },
];
const PERSONAS = [
  { id:'maria', nombre:'María', emoji:'👩' },
  { id:'pepe',  nombre:'Pepe',  emoji:'👨' },
  { id:'lola',  nombre:'Lola',  emoji:'👵' },
  { id:'leo',   nombre:'Leo',   emoji:'👦' },
  { id:'ana',   nombre:'Ana',   emoji:'👧' },
];
const MUEBLES = [
  { id:'silla',  nombre:'la silla',  corto:'silla',  emoji:'🪑' },
  { id:'sofa',   nombre:'el sofá',   corto:'sofa',   emoji:'🛋️' },
  { id:'planta', nombre:'la planta', corto:'planta', emoji:'🪴' },
  { id:'tele',   nombre:'la tele',   corto:'tele',   emoji:'📺' },
  { id:'cama',   nombre:'la cama',   corto:'cama',   emoji:'🛏️' },
];

/* Curva de dificultad: parámetros por nivel (infinito; se satura en topes) */
function paramsNivel(n) {
  return {
    cols: n < 3 ? 6 : n < 6 ? 7 : 8,
    rows: n < 3 ? 5 : n < 8 ? 5 : 6,
    personas: n < 3 ? 1 : n < 8 ? 2 : 3,
    distractores: Math.min(Math.floor((n - 1) / 2) + (n > 10 ? 1 : 0), 5),
    muebles: Math.min(Math.floor(n / 2), 5),
    tiposMision: n < 3 ? ['dar'] : ['dar', 'baul'],
  };
}
/* Desbloqueos anunciados al superar el nivel (n = nivel recién superado) */
const DESBLOQUEOS = {
  1: 'Nivel 2: primer mueble que bloquea el paso 🛋️',
  2: 'Nivel 3: personaje nuevo, baúles 🧰 y un objeto-trampa',
  4: 'Nivel 5: el imperativo negativo da +30 («no la pongas…»)',
  5: 'Nivel 6: escena más ancha y más distractores',
  7: 'Nivel 8: ¡tercer personaje y escena grande 8×6!',
  11: 'Nivel 12: máxima dificultad: 6 objetos y 5 muebles',
};

/* ---------- Estado ---------- */
const S = {
  nivel: 1, puntos: 0, puntosNivel: 0, comandos: 0, racha: 0, rachaMax: 0,
  escena: null, robot: null, llevando: null, ultimaDir: 'derecha',
  ultimoObjetoMencionado: null, negativoUsado: false, misionCompletada: false,
  sonido: true, maxNivel: 1, record: 0, animando: false,
};

/* ---------- Persistencia (con try/catch) ---------- */
function cargarProgreso() {
  try {
    const p = JSON.parse(localStorage.getItem('oyerobot_progreso') || '{}');
    if (p.maxNivel) S.maxNivel = p.maxNivel;
    if (p.record) S.record = p.record;
    if (typeof p.sonido === 'boolean') S.sonido = p.sonido;
  } catch (e) { /* sin almacenamiento: seguimos */ }
}
function guardarProgreso() {
  try {
    localStorage.setItem('oyerobot_progreso', JSON.stringify({
      maxNivel: S.maxNivel, record: S.record, sonido: S.sonido,
    }));
  } catch (e) { /* sin almacenamiento: seguimos */ }
}

/* ---------- Utilidades ---------- */
const $ = id => document.getElementById(id);
function norm(t) {
  return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[¡!¿?.,;]/g, ' ').replace(/\s+/g, ' ').trim();
}
function rnd(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function barajar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Generación de nivel (validada con BFS) ---------- */
function generarNivel(n) {
  const p = paramsNivel(n);
  for (let intento = 0; intento < 60; intento++) {
    const esc = intentarGenerar(n, p);
    if (esc) return esc;
  }
  // Último recurso: escena mínima garantizada
  return intentarGenerar(n, { ...p, muebles: 0, distractores: 0 }) || escenaMinima(p);
}

function intentarGenerar(n, p) {
  const celdas = [];
  for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) celdas.push({ r, c });
  let libres = barajar(celdas);
  const ocupa = new Set();
  const toma = (filtro) => {
    const i = libres.findIndex(cl => !ocupa.has(cl.r + ',' + cl.c) && (!filtro || filtro(cl)));
    if (i < 0) return null;
    const cl = libres[i]; ocupa.add(cl.r + ',' + cl.c); return cl;
  };

  // Personas en bordes con su baúl en celda adyacente del borde
  const personas = barajar(PERSONAS).slice(0, p.personas).map(per => ({ ...per }));
  for (const per of personas) {
    const sitio = toma(cl => (cl.r === 0 || cl.r === p.rows - 1 || cl.c === 0 || cl.c === p.cols - 1));
    if (!sitio) return null;
    per.r = sitio.r; per.c = sitio.c;
    const ady = [[0,1],[0,-1],[1,0],[-1,0]].map(([dr,dc]) => ({ r: sitio.r+dr, c: sitio.c+dc }))
      .filter(x => x.r>=0 && x.r<p.rows && x.c>=0 && x.c<p.cols && !ocupa.has(x.r+','+x.c));
    if (!ady.length) return null;
    const b = rnd(ady); ocupa.add(b.r + ',' + b.c);
    per.baul = { r: b.r, c: b.c };
  }

  // Objetos: objetivo + distractores
  const objetos = barajar(OBJETOS).slice(0, 1 + p.distractores).map(o => ({ ...o }));
  for (const o of objetos) {
    const sitio = toma(); if (!sitio) return null;
    o.r = sitio.r; o.c = sitio.c; o.enSuelo = true;
  }

  // Muebles
  const muebles = barajar(MUEBLES).slice(0, p.muebles).map(m => ({ ...m }));
  for (const m of muebles) {
    const sitio = toma(); if (!sitio) return null;
    m.r = sitio.r; m.c = sitio.c;
  }

  // Robot
  const sitioR = toma(); if (!sitioR) return null;
  const robot = { r: sitioR.r, c: sitioR.c };

  // Misión
  const objetivo = objetos[0];
  const destinatario = rnd(personas);
  const tipo = rnd(p.tiposMision);

  const esc = { n, rows: p.rows, cols: p.cols, personas, objetos, muebles, robot,
                mision: { tipo, objeto: objetivo, persona: destinatario } };

  // Validación BFS: robot→objeto y objeto→destino deben ser alcanzables
  if (!alcanzable(esc, robot, { r: objetivo.r, c: objetivo.c })) return null;
  const meta = tipo === 'baul' ? destinatario.baul : { r: destinatario.r, c: destinatario.c };
  if (!alcanzable(esc, { r: objetivo.r, c: objetivo.c }, meta)) return null;

  // Par de comandos para las estrellas (ruta óptima ≈ 4 comandos con destinos)
  esc.par = 5;
  return esc;
}

function escenaMinima(p) {
  const per = { ...PERSONAS[0], r: 0, c: p.cols - 1, baul: { r: 1, c: p.cols - 1 } };
  const obj = { ...OBJETOS[0], r: Math.floor(p.rows/2), c: Math.floor(p.cols/2), enSuelo: true };
  return { n: S.nivel, rows: p.rows, cols: p.cols, personas: [per], objetos: [obj], muebles: [],
           robot: { r: p.rows - 1, c: 0 }, mision: { tipo: 'dar', objeto: obj, persona: per }, par: 5 };
}

function esBloqueada(esc, r, c) {
  if (r < 0 || r >= esc.rows || c < 0 || c >= esc.cols) return true;
  if (esc.muebles.some(m => m.r === r && m.c === c)) return true;
  if (esc.personas.some(p => (p.r === r && p.c === c) || (p.baul.r === r && p.baul.c === c))) return true;
  return false;
}

/* BFS: devuelve camino (lista de celdas) hasta destino o celda adyacente al destino */
function caminoHacia(esc, desde, hasta, exacto = false) {
  const llave = (r, c) => r + ',' + c;
  const objetivoOk = (r, c) => exacto
    ? (r === hasta.r && c === hasta.c)
    : (Math.abs(r - hasta.r) + Math.abs(c - hasta.c) <= 1);
  if (objetivoOk(desde.r, desde.c)) return [];
  const cola = [[desde.r, desde.c]];
  const visto = { [llave(desde.r, desde.c)]: null };
  while (cola.length) {
    const [r, c] = cola.shift();
    for (const [dr, dc] of [[0,1],[0,-1],[1,0],[-1,0]]) {
      const nr = r + dr, nc = c + dc, k = llave(nr, nc);
      if (visto[k] !== undefined) continue;
      // el destino exacto puede ser una celda "bloqueada" solo si es a donde vamos
      const esMeta = objetivoOk(nr, nc);
      if (esBloqueada(esc, nr, nc) && !(exacto && nr === hasta.r && nc === hasta.c)) {
        if (!esMeta || exacto) { visto[k] = 'X'; continue; }
      }
      visto[k] = llave(r, c);
      if (esMeta && !esBloqueada(esc, nr, nc)) {
        // reconstruir
        const camino = [[nr, nc]];
        let cur = llave(r, c);
        while (cur && visto[cur] !== null) { const [a,b] = cur.split(',').map(Number); camino.unshift([a,b]); cur = visto[cur]; }
        return camino.map(([a,b]) => ({ r: a, c: b }));
      }
      if (!esBloqueada(esc, nr, nc)) cola.push([nr, nc]);
    }
  }
  return null;
}
function alcanzable(esc, desde, hasta) { return caminoHacia(esc, desde, hasta) !== null; }

/* ---------- Render ---------- */
function renderEscena() {
  const esc = S.escena;
  const cont = $('escena');
  cont.style.setProperty('--cols', esc.cols);
  cont.style.setProperty('--rows', esc.rows);
  cont.innerHTML = '';
  const pct = (r, c) => `left:calc(100% / ${esc.cols} * ${c}); top:calc(100% / ${esc.rows} * ${r});`;
  const item = (cls, r, c, emoji, nombre) => {
    const d = document.createElement('div');
    d.className = 'celda ' + cls;
    d.style.cssText = pct(r, c);
    d.innerHTML = `<span class="emo">${emoji}</span>` + (nombre ? `<span class="nom">${nombre}</span>` : '');
    cont.appendChild(d);
    return d;
  };
  for (const m of esc.muebles) item('mueble', m.r, m.c, m.emoji, m.corto.toUpperCase());
  for (const o of esc.objetos) if (o.enSuelo) item('objeto', o.r, o.c, o.emoji, '');
  for (const p of esc.personas) {
    item('persona', p.r, p.c, p.emoji, p.nombre.toUpperCase());
    item('baul', p.baul.r, p.baul.c, '🧰', 'BAÚL DE ' + p.nombre.toUpperCase());
  }
  const rb = item('robot', esc.robot.r, esc.robot.c, '🤖', '');
  rb.id = 'robotEl';
  if (S.llevando) {
    const carga = document.createElement('span');
    carga.className = 'carga'; carga.textContent = S.llevando.emoji;
    rb.appendChild(carga);
  }
}

function renderHUD() {
  $('hudNivel').textContent = S.nivel;
  $('hudPuntos').textContent = S.puntos;
  const mult = multiplicador();
  $('hudRacha').textContent = '×' + mult;
  $('hudRachaPill').classList.toggle('on', mult > 1);
  const m = S.escena.mision;
  $('misionTexto').innerHTML = m.tipo === 'dar'
    ? `Coge <b>${m.objeto.nombre}</b> y dásel${m.objeto.gen === 'f' ? 'a' : 'o'} a <u>${m.persona.nombre}</u>`
    : `Pon <b>${m.objeto.nombre}</b> en el baúl de <u>${m.persona.nombre}</u>`;
}

function multiplicador() { return S.racha >= 9 ? 4 : S.racha >= 6 ? 3 : S.racha >= 3 ? 2 : 1; }

/* ---------- Sonido (Web Audio) ---------- */
let actx = null;
function tono(frecs, dur = 0.16, tipo = 'sine', vol = 0.16) {
  if (!S.sonido) return;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime;
    frecs.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = tipo; o.frequency.value = f;
      const t = t0 + i * dur * 0.75;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(actx.destination);
      o.start(t); o.stop(t + dur + 0.05);
    });
  } catch (e) { /* sin audio */ }
}
const sndOk = () => tono([660], 0.12);
const sndPaso = () => tono([440], 0.07, 'triangle', 0.08);
const sndCoge = () => tono([523, 784], 0.12);
const sndError = () => tono([180], 0.25, 'sawtooth', 0.07);
const sndEntrega = () => tono([523, 659, 784, 1047], 0.18);
const sndNivel = () => tono([392, 523, 659, 784, 1047], 0.2);
const sndRacha = () => tono([880, 1175], 0.1, 'square', 0.06);

/* ---------- Efectos visuales ---------- */
function popPuntos(texto, clase = 'verde') {
  const esc = $('escena');
  const rb = $('robotEl');
  const d = document.createElement('div');
  d.className = 'scorepop ' + clase;
  d.textContent = texto;
  if (rb) { d.style.left = rb.style.left; d.style.top = rb.style.top; }
  esc.appendChild(d);
  setTimeout(() => d.remove(), 1400);
}
function confeti() {
  if (reduceMotion) return;
  const esc = $('escena');
  const colores = ['#FF2DA6','#00C8FF','#FACC15','#39FF14','#A855F7','#FF8A3D'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('i');
    p.className = 'confeti';
    p.style.cssText = `left:${Math.random()*100}%; background:${rnd(colores)};
      animation-delay:${Math.random()*0.5}s; animation-duration:${1.4+Math.random()*1.2}s;`;
    esc.appendChild(p);
    setTimeout(() => p.remove(), 2800);
  }
}
function celebraPersona(per) {
  document.querySelectorAll('.persona').forEach(el => {
    if (el.textContent.includes(per.nombre.toUpperCase())) el.classList.add('celebra');
  });
  document.querySelectorAll('.baul').forEach(el => {
    if (el.textContent.includes(per.nombre.toUpperCase())) el.classList.add('brilla');
  });
}
function toast(texto) {
  const t = $('toast');
  t.textContent = texto;
  t.classList.add('on');
  setTimeout(() => t.classList.remove('on'), 1800);
}

/* ---------- Núcleo de comandos ---------- */
function exito(pts, etiqueta, sonido = sndOk) {
  S.comandos++;
  const multAntes = multiplicador();
  S.racha++;
  S.rachaMax = Math.max(S.rachaMax, S.racha);
  const mult = multiplicador();
  const total = pts * mult;
  S.puntos += total; S.puntosNivel += total;
  if (mult > multAntes) { toast('⚡ RACHA ×' + mult); sndRacha(); }
  sonido();
  popPuntos('+' + total + (etiqueta ? ' ' + etiqueta : ''));
  renderHUD();
}
function fallo(msg) {
  S.comandos++;
  S.racha = 0;
  sndError();
  setEstado('❌ ' + msg);
  renderHUD();
}
function setEstado(html) { $('vozEstado').innerHTML = html; }

function buscarEntidad(texto) {
  const esc = S.escena;
  for (const p of esc.personas) {
    if (texto.includes('baul de ' + norm(p.nombre))) return { tipo: 'baul', ref: p, pos: p.baul };
  }
  for (const p of esc.personas) if (texto.includes(norm(p.nombre))) return { tipo: 'persona', ref: p, pos: p };
  for (const o of esc.objetos) if (o.enSuelo && texto.includes(o.corto)) return { tipo: 'objeto', ref: o, pos: o };
  for (const m of esc.muebles) if (texto.includes(m.corto)) return { tipo: 'mueble', ref: m, pos: m };
  return null;
}
function adyacente(a, b) { return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) <= 1; }

/* Mueve el robot por un camino, paso a paso animado */
function moverPorCamino(camino, alTerminar) {
  S.animando = true;
  const esc = S.escena;
  let i = 0;
  const paso = () => {
    if (i >= camino.length) {
      S.animando = false;
      if (alTerminar) alTerminar();
      return;
    }
    esc.robot.r = camino[i].r; esc.robot.c = camino[i].c;
    const rb = $('robotEl');
    rb.style.left = `calc(100% / ${esc.cols} * ${esc.robot.c})`;
    rb.style.top = `calc(100% / ${esc.rows} * ${esc.robot.r})`;
    sndPaso();
    i++;
    setTimeout(paso, reduceMotion ? 40 : 240);
  };
  paso();
}

function procesarComando(bruto) {
  if (S.misionCompletada || S.animando) return;
  const t = norm(bruto);
  if (!t) return;
  $('vozUltima').textContent = '«' + bruto.trim() + '»';
  const esc = S.escena;
  const robot = esc.robot;

  /* --- Imperativo negativo: reconocimiento pedagógico (+30, una vez por nivel) --- */
  if (/^no\s+(la |lo |le |se la |se lo )?(pongas|des|dejes|metas|lleves|vayas|entres|toques|cojas)/.test(t)) {
    if (!S.negativoUsado) {
      S.negativoUsado = true;
      exito(30, '¡negativo!');
      setEstado('🤖 Entendido: ¡no lo haré! <b>+30 por el imperativo negativo</b>');
    } else {
      setEstado('🤖 Entendido, no lo haré (el bonus de negativo ya está usado en este nivel).');
    }
    return;
  }

  /* --- Soltar el objeto --- */
  if (/(sueltal[oa]|dejal[oa]\b(?!.*baul)|sueltala aqui|dejala aqui|dejalo aqui)/.test(t) && !/baul|encima|sobre/.test(t)) {
    if (!S.llevando) return fallo('No llevo nada que soltar.');
    avisoPronombre(t, /sueltala|dejala/.test(t) ? 'f' : /sueltalo|dejalo/.test(t) ? 'm' : null);
    S.llevando.enSuelo = true; S.llevando.r = robot.r; S.llevando.c = robot.c;
    const nombre = S.llevando.nombre;
    S.llevando = null;
    exito(5, '');
    setEstado(`🤖 He soltado ${nombre} aquí.`);
    renderEscena(); return;
  }

  /* --- Entregar a persona: "dásela a María", "dale la llave a Pepe" --- */
  let m = t.match(/(?:dasel[oa]|daselo|entregasel[oa]|dale|da|entrega(?:le)?)\s*(?:l[oa]\s+)?(?:el\s+|la\s+)?([a-zñ]+)?\s*a\s+([a-zñ]+)/);
  if (m && (t.startsWith('das') || t.startsWith('da') || t.startsWith('entrega'))) {
    const per = esc.personas.find(p => norm(p.nombre) === m[2]);
    if (!per) return fallo('No conozco a nadie llamado así.');
    if (!S.llevando) return fallo('Primero tengo que coger un objeto: di «coge ' + esc.mision.objeto.nombre + '».');
    if (!adyacente(robot, per)) return fallo('Estoy lejos de ' + per.nombre + '. Di «ve hacia ' + per.nombre + '».');
    const pron = /dasela/.test(t) ? 'f' : /daselo/.test(t) ? 'm' : null;
    avisoPronombre(t, pron);
    entregar(per, 'dar');
    return;
  }

  /* --- Poner en baúl: "ponla en el baúl de Pepe", "métela en el baúl de María" --- */
  m = t.match(/(?:pon|mete|deja|guarda)\s*(l[oa])?\s*.*baul de ([a-zñ]+)/);
  if (m) {
    const per = esc.personas.find(p => norm(p.nombre) === m[2]);
    if (!per) return fallo('Ese baúl no está en la escena.');
    if (!S.llevando) return fallo('No llevo ningún objeto todavía.');
    if (!adyacente(robot, per.baul)) return fallo('Estoy lejos del baúl. Di «ve hacia el baúl de ' + per.nombre + '».');
    avisoPronombre(t, m[1] === 'la' ? 'f' : m[1] === 'lo' ? 'm' : null);
    entregar(per, 'baul');
    return;
  }

  /* --- Coger objeto: "coge la llave", "tómala" --- */
  m = t.match(/(?:coge|toma|agarra|recoge|pilla)\s*(l[oa])?\s*(?:el\s+|la\s+)?([a-zñ]+)?/);
  if (m && /(coge|toma|agarra|recoge|pilla|cogel[oa]|tomal[oa])/.test(t)) {
    if (S.llevando) return fallo('Ya llevo ' + S.llevando.nombre + '. Di «suéltalo» primero si quieres cambiar.');
    let obj = null;
    if (m[2]) obj = esc.objetos.find(o => o.enSuelo && o.corto === m[2]);
    if (!obj && /cogela|tomala|cogelo|tomalo|^(coge|toma)l[oa]$/.test(t.replace(/\s/g, ''))) {
      obj = S.ultimoObjetoMencionado && S.ultimoObjetoMencionado.enSuelo ? S.ultimoObjetoMencionado : null;
      if (!obj) obj = esc.objetos.filter(o => o.enSuelo).sort((a, b) =>
        (Math.abs(a.r-robot.r)+Math.abs(a.c-robot.c)) - (Math.abs(b.r-robot.r)+Math.abs(b.c-robot.c)))[0];
      if (obj) avisoPronombre(t, /cogela|tomala/.test(t.replace(/\s/g,'')) ? 'f' : 'm', obj);
    }
    if (!obj) return fallo('No veo ese objeto en la escena.');
    if (!adyacente(robot, obj) && !(robot.r === obj.r && robot.c === obj.c)) {
      return fallo('Estoy lejos de ' + obj.nombre + '. Di «ve hacia ' + obj.corto + '».');
    }
    obj.enSuelo = false; S.llevando = obj; S.ultimoObjetoMencionado = obj;
    exito(10, '', sndCoge);
    setEstado('🤖 ¡Tengo ' + obj.nombre + '! Ahora llévasel' + (esc.mision.objeto.gen === 'f' ? 'a' : 'o') + ' a su destino.');
    renderEscena(); renderHUD(); return;
  }

  /* --- Destino con preposición: "ponte al lado de la mesa", "ve hacia María", "acércate a la llave" --- */
  m = t.match(/(?:ve(?:te)?|anda|camina|acercate|ponte|colocate|situate|dirigete)\s+(?:hacia|hasta|al lado de|junto a|cerca de|delante de|a|al)\s+(.+)/);
  if (m) {
    const ent = buscarEntidad(t);
    if (ent) {
      if (ent.tipo === 'objeto') S.ultimoObjetoMencionado = ent.ref;
      const camino = caminoHacia(esc, robot, ent.pos);
      if (!camino) return fallo('No encuentro un camino hasta ahí. ¡Hay muebles bloqueando!');
      const conPreposicion = /(hacia|al lado de|junto a|cerca de|delante de|hasta)/.test(t);
      moverPorCamino(camino, () => {
        exito(conPreposicion ? 15 : 10, conPreposicion ? '¡preposición!' : '');
        setEstado('🤖 Ya estoy al lado. ¿Y ahora qué?');
      });
      return;
    }
    // si no hay entidad reconocida, puede ser dirección: cae al bloque siguiente
  }

  /* --- Paso a paso: "sube", "baja", "ve a la derecha", "avanza" --- */
  let dir = null;
  if (/\b(sube|arriba)\b/.test(t)) dir = 'arriba';
  else if (/\b(baja|abajo)\b/.test(t)) dir = 'abajo';
  else if (/\bizquierda\b/.test(t)) dir = 'izquierda';
  else if (/\bderecha\b/.test(t)) dir = 'derecha';
  else if (/\b(avanza|sigue|adelante|otro paso)\b/.test(t)) dir = S.ultimaDir;
  if (dir) {
    S.ultimaDir = dir;
    const d = { arriba: [-1,0], abajo: [1,0], izquierda: [0,-1], derecha: [0,1] }[dir];
    const nr = robot.r + d[0], nc = robot.c + d[1];
    if (esBloqueada(esc, nr, nc)) return fallo('¡No puedo! Hay algo bloqueando hacia ' + dir + '.');
    moverPorCamino([{ r: nr, c: nc }], () => {
      exito(5, '');
      setEstado('🤖 Un paso hacia ' + dir + '. (Pista: «ve hacia…» da más puntos)');
    });
    return;
  }

  fallo('No te he entendido. Mira los comandos de ejemplo de la derecha.');
}

/* Aviso pedagógico de género del pronombre (no penaliza, solo corrige) */
function avisoPronombre(t, pronGen, objeto) {
  const obj = objeto || S.llevando;
  if (!obj || !pronGen || pronGen === obj.gen) return;
  const correcto = obj.gen === 'f' ? 'la' : 'lo';
  toast(`💡 ${obj.nombre} es ${obj.gen === 'f' ? 'femenino' : 'masculino'}: «…${correcto}»`);
}

function entregar(per, modo) {
  const esc = S.escena, mis = esc.mision;
  const objeto = S.llevando;
  const esObjetoCorrecto = objeto.id === mis.objeto.id;
  const esPersonaCorrecta = per.id === mis.persona.id;
  const esModoCorrecto = modo === mis.tipo;
  if (!esObjetoCorrecto) {
    return fallo(per.nombre + ' no quiere ' + objeto.nombre + '. La misión pide ' + mis.objeto.nombre + '.');
  }
  if (!esPersonaCorrecta) {
    return fallo('¡Destinatario equivocado! La misión es para ' + mis.persona.nombre + '.');
  }
  if (!esModoCorrecto) {
    return fallo(mis.tipo === 'baul'
      ? 'La misión dice ponerlo en su BAÚL, no dárselo en mano.'
      : 'La misión dice dárselo EN MANO a ' + mis.persona.nombre + '.');
  }
  // ¡Entrega correcta!
  S.llevando = null;
  S.misionCompletada = true;
  exito(25, modo === 'dar' ? '¡DÁSELO!' : '¡AL BAÚL!', sndEntrega);
  setEstado('🎉 ¡Misión cumplida! ' + per.nombre + ' está feliz.');
  renderEscena();
  celebraPersona(per);
  confeti();
  setTimeout(mostrarNivelSuperado, reduceMotion ? 400 : 1800);
}

/* ---------- Niveles ---------- */
function empezarNivel(n) {
  S.nivel = n; S.puntosNivel = 0; S.comandos = 0; S.racha = 0; S.rachaMax = 0;
  S.llevando = null; S.negativoUsado = false; S.misionCompletada = false;
  S.ultimoObjetoMencionado = null;
  S.escena = generarNivel(n);
  renderEscena(); renderHUD();
  setEstado('🤖 ¡Hola! Dame una orden. Empieza con «ve hacia ' + S.escena.mision.objeto.corto + '».');
  $('vozUltima').textContent = '–';
  pantalla('juego');
}

function estrellas() {
  const par = S.escena.par;
  if (S.comandos <= par + 1) return 3;
  if (S.comandos <= par + 4) return 2;
  return 1;
}

function mostrarNivelSuperado() {
  sndNivel();
  const e = estrellas();
  $('lvlTitulo').textContent = '🎉 ¡NIVEL ' + S.nivel + ' SUPERADO!';
  $('lvlEstrellas').textContent = '⭐'.repeat(e) + '☆'.repeat(3 - e);
  const desbloqueo = DESBLOQUEOS[S.nivel] ? `<br>🆕 ${DESBLOQUEOS[S.nivel]}` : '';
  $('lvlStats').innerHTML =
    `Puntos del nivel: <b>${S.puntosNivel}</b> · Comandos: <b>${S.comandos}</b><br>` +
    `Mejor racha: <b>×${S.rachaMax >= 9 ? 4 : S.rachaMax >= 6 ? 3 : S.rachaMax >= 3 ? 2 : 1}</b> (${S.rachaMax} seguidos)` +
    desbloqueo;
  S.maxNivel = Math.max(S.maxNivel, S.nivel + 1);
  S.record = Math.max(S.record, S.puntos);
  guardarProgreso();
  $('lvlModal').style.display = 'flex';
}

/* ---------- Detección de plataforma ---------- */
const PLAT = (() => {
  const ua = navigator.userAgent || '';
  // iPadOS moderno se hace pasar por Mac: lo delata el táctil
  const esIOS = /iPad|iPhone|iPod/.test(ua) ||
                (/Mac/.test(navigator.platform || '') && (navigator.maxTouchPoints || 0) > 1);
  const esAndroid = /Android/i.test(ua);
  // En iOS TODOS los navegadores son WebKit, pero solo Safari expone el API de voz.
  // CriOS=Chrome, FxiOS=Firefox, EdgiOS=Edge, OPiOS/OPT=Opera (en iOS, sin voz).
  const esSafariIOS = esIOS && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//i.test(ua);
  const SRClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  return { esIOS, esAndroid, esSafariIOS, SRClass, tieneSR: !!SRClass };
})();

/* ---------- Aviso de navegador recomendado ---------- */
function avisoNavegador() {
  let msg = null;
  if (PLAT.esIOS && !PLAT.tieneSR) {
    msg = '📱 En iPhone/iPad el reconocimiento de voz solo funciona en <b>Safari</b> (Chrome y otros navegadores en iOS no lo tienen). Abre esta página en Safari, o juega escribiendo los comandos.';
  } else if (PLAT.esIOS && PLAT.tieneSR) {
    msg = '📱 Voz en iPhone/iPad (Safari): pulsa «Hablar», espera un instante y di <b>frases cortas</b>. El micrófono se reactiva solo entre frase y frase.';
  } else if (PLAT.esAndroid && !PLAT.tieneSR) {
    msg = '🤖 En Android, usa <b>Chrome</b> para jugar con la voz, o escribe los comandos.';
  } else if (!PLAT.tieneSR) {
    msg = '💻 Tu navegador no tiene reconocimiento de voz. Usa <b>Chrome</b> o <b>Edge</b>, o escribe los comandos.';
  }
  if (msg) {
    $('avisoTexto').innerHTML = msg;
    $('avisoNavegador').style.display = 'flex';
  }
}

/* ---------- Reconocimiento de voz (patrón seguro para iOS/WebKit) ----------
   En iOS Safari, webkitSpeechRecognition existe pero:
   - continuous:true ROMPE el reconocimiento -> siempre false
   - la instancia queda inservible tras onend -> instancia NUEVA en cada arranque
   - el reinicio inmediato falla -> reinicio con retardo (300ms)                */
let rec = null, escuchando = false, reinicioTimer = null;

function crearReconocedor() {
  const r = new PLAT.SRClass();
  r.lang = 'es-ES';
  r.continuous = false;      // imprescindible: true rompe iOS/WebKit
  r.interimResults = false;  // iOS no los gestiona de forma fiable
  r.maxAlternatives = 1;
  r.onresult = (ev) => {
    const res = ev.results[ev.results.length - 1];
    const texto = res && res[0] ? res[0].transcript : '';
    if (texto && texto.trim()) procesarComando(texto);
  };
  r.onend = () => {
    if (escuchando) {
      clearTimeout(reinicioTimer);
      reinicioTimer = setTimeout(() => {
        if (!escuchando) return;
        try {
          if (PLAT.esIOS) rec = crearReconocedor(); // instancia fresca: clave en iOS
          rec.start();
        } catch (e) {
          // InvalidStateError u otros: recrear y reintentar una vez
          try { rec = crearReconocedor(); rec.start(); }
          catch (e2) { escuchando = false; }
        }
        actualizaBotonVoz();
      }, PLAT.esIOS ? 300 : 100);
    }
    actualizaBotonVoz();
  };
  r.onerror = (ev) => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      escuchando = false;
      setEstado('🎙️ Permiso de micrófono denegado. Actívalo en los ajustes del navegador o usa el cuadro de texto.');
      actualizaBotonVoz();
    } else if (ev.error === 'audio-capture') {
      escuchando = false;
      setEstado('🎙️ No encuentro el micrófono. Conéctalo o usa el cuadro de texto.');
      actualizaBotonVoz();
    }
    // 'no-speech' y 'aborted' no detienen: onend se encarga del reinicio
  };
  return r;
}

function iniciarVoz() {
  avisoNavegador();
  if (!PLAT.tieneSR) {
    $('btnVoz').disabled = true;
    $('btnVoz').textContent = '🎤 (no disponible)';
    setEstado(PLAT.esIOS
      ? 'En iOS, abre esta página en Safari para jugar con la voz. Mientras, escribe los comandos.'
      : 'Tu navegador no soporta voz. Usa el cuadro de texto.');
    return;
  }
  rec = crearReconocedor();
}

function toggleVoz() {
  if (!rec) return;
  escuchando = !escuchando;
  clearTimeout(reinicioTimer);
  try {
    if (escuchando) {
      if (PLAT.esIOS) rec = crearReconocedor(); // arranque siempre con instancia fresca en iOS
      rec.start();
    } else {
      rec.stop();
    }
  } catch (e) {
    try { rec = crearReconocedor(); if (escuchando) rec.start(); }
    catch (e2) { escuchando = false; }
  }
  actualizaBotonVoz();
  if (escuchando) {
    setEstado(PLAT.esIOS
      ? '🎙️ Te escucho… Di frases cortas; el micro se reactiva entre frases.'
      : '🎙️ Te escucho…');
  }
}
function actualizaBotonVoz() {
  const b = $('btnVoz');
  b.classList.toggle('escuchando', escuchando);
  b.textContent = escuchando ? '🎙️ Escuchando…' : '🎤 Hablar';
}

/* ---------- Navegación de pantallas ---------- */
function pantalla(cual) {
  $('menu').style.display = cual === 'menu' ? 'flex' : 'none';
  $('juego').style.display = cual === 'juego' ? 'block' : 'none';
  $('ayuda').style.display = cual === 'ayuda' ? 'block' : 'none';
  $('progreso').style.display = cual === 'progreso' ? 'block' : 'none';
  $('lvlModal').style.display = 'none';
  if (cual === 'menu' && escuchando) toggleVoz();
}

function renderProgreso() {
  $('progNivel').textContent = S.maxNivel;
  $('progRecord').textContent = S.record;
  pantalla('progreso');
}

/* ---------- Arranque ---------- */
document.addEventListener('DOMContentLoaded', () => {
  cargarProgreso();
  iniciarVoz();
  $('btnJugar').addEventListener('click', () => { S.puntos = 0; empezarNivel(1); });
  $('btnContinuar').addEventListener('click', () => { S.puntos = 0; empezarNivel(S.maxNivel); });
  $('btnAyuda').addEventListener('click', () => pantalla('ayuda'));
  $('btnProgreso').addEventListener('click', renderProgreso);
  document.querySelectorAll('.volverMenu').forEach(b => b.addEventListener('click', () => pantalla('menu')));
  $('btnVoz').addEventListener('click', toggleVoz);
  $('btnSiguiente').addEventListener('click', () => empezarNivel(S.nivel + 1));
  $('btnRepetir').addEventListener('click', () => { S.puntos -= S.puntosNivel; empezarNivel(S.nivel); });
  $('txtForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = $('txtComando').value;
    $('txtComando').value = '';
    procesarComando(v);
  });
  $('btnSonido').addEventListener('click', () => {
    S.sonido = !S.sonido;
    $('btnSonido').textContent = S.sonido ? '🔊' : '🔇';
    guardarProgreso();
  });
  $('btnSonido').textContent = S.sonido ? '🔊' : '🔇';
  $('avisoCerrar').addEventListener('click', () => { $('avisoNavegador').style.display = 'none'; });
  $('btnContinuar').style.display = S.maxNivel > 1 ? 'flex' : 'none';
  $('contNivel').textContent = S.maxNivel;
  pantalla('menu');
});

/* Exponer para pruebas */
window.OyeRobot = { S, procesarComando, empezarNivel, generarNivel, paramsNivel, caminoHacia, norm };
