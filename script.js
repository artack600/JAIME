'use strict';

/* =========================================================
   JaimeGo - lógica de la página
   Pantallas: pedir viaje -> buscando -> seguimiento -> final
   ========================================================= */

/* ---------- Datos ---------- */
const PLACES = [
  { id: 'sd',  name: 'Santo Domingo de Heredia',   lat: 9.9808,  lng: -84.0928 },
  { id: 'sj',  name: 'San José Centro',            lat: 9.9334,  lng: -84.0833 },
  { id: 'he',  name: 'Heredia Centro',             lat: 9.9986,  lng: -84.1165 },
  { id: 'cj',  name: 'Casa de Jaime (no avisar)',  lat: 9.9700,  lng: -84.0700 },
  { id: 'es',  name: 'Escazú',                     lat: 9.9190,  lng: -84.1400 },
  { id: 'al',  name: 'Alajuela',                   lat: 10.0163, lng: -84.2116 },
  { id: 'sjo', name: 'Aeropuerto Juan Santamaría', lat: 9.9939,  lng: -84.2088 },
  { id: 'ca',  name: 'Cartago',                    lat: 9.8644,  lng: -83.9194 },
  { id: 'pu',  name: 'Puntarenas',                 lat: 9.9763,  lng: -84.8384 },
  { id: 'ja',  name: 'Jacó',                       lat: 9.6140,  lng: -84.6280 },
  { id: 'ma',  name: 'Manuel Antonio',             lat: 9.3920,  lng: -84.1370 },
  { id: 'fo',  name: 'La Fortuna',                 lat: 10.4679, lng: -84.6427 },
  { id: 'mv',  name: 'Monteverde',                 lat: 10.3009, lng: -84.8250 },
  { id: 'li',  name: 'Liberia',                    lat: 10.6350, lng: -85.4377 },
  { id: 'ta',  name: 'Tamarindo',                  lat: 10.2993, lng: -85.8371 },
  { id: 'lm',  name: 'Limón',                      lat: 9.9907,  lng: -83.0360 },
  { id: 'pv',  name: 'Puerto Viejo de Talamanca',  lat: 9.6553,  lng: -82.7533 }
];

const CANCEL_FEE = 2000;
const COFFEE_FEE = 500;

const PICKUP_EVENTS = [
  { at: 0,    text: 'Jaime salió de su casa. Se devolvió una vez por las llaves.' },
  { at: 0.3,  text: 'Jaime paró a saludar a un conocido. Dice que son dos minutos.' },
  { at: 0.55, text: 'Jaime encontró presa. Dice que no es su culpa.' },
  { at: 0.85, text: 'Jaime está llegando. (Todavía no.)' }
];

const CHAT_DEFAULTS = [
  'Ok.', 'Vea.', 'Ah.', 'Seguro.', 'Mmm.',
  'Estoy manejando, escribo después.', 'Eso mismo pensaba yo.', 'Podría ser.'
];

/* ---------- Utilidades ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const place = id => PLACES.find(p => p.id === id);
const HOME = place('cj');

const fmtMoney = n => '₡' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
const fmtKm = km => (Math.round(km * 10) / 10).toString().replace('.', ',');
const rad = d => d * Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function haversine(a, b) {
  const R = 6371;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 +
            Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// Distancia por carretera aproximada: en línea recta x 1,35
const roadKm = (a, b) => haversine(a, b) * 1.35;

function moodNow() {
  const h = new Date().getHours();
  if (h < 6)  return { mult: 2.0,  label: 'Dormido (lo despertaste)' };
  if (h < 10) return { mult: 1.0,  label: 'Recién cafeteado' };
  if (h < 12) return { mult: 1.15, label: 'Productivo' };
  if (h < 14) return { mult: 1.4,  label: 'Con hambre' };
  if (h < 18) return { mult: 1.2,  label: 'Con sueño de la tarde' };
  if (h < 21) return { mult: 1.5,  label: 'Viendo el partido' };
  return { mult: 1.8, label: 'Quiere estar durmiendo' };
}

/* ---------- Estado general ---------- */
const state = {
  run: 0,          // se incrementa para cancelar animaciones y temporizadores viejos
  timers: [],
  raf: null,
  trip: null,      // cotización del viaje en curso
  stopFeeApplied: false,
  tipPct: 0,
  finalTotal: 0
};

function later(fn, ms) {
  state.timers.push(setTimeout(fn, ms));
}
function stopEverything() {
  state.run++;
  state.timers.forEach(clearTimeout);
  state.timers = [];
  if (state.raf) cancelAnimationFrame(state.raf);
  state.raf = null;
}
function show(screenId) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === screenId));
  window.scrollTo({ top: 0 });
}

/* ---------- Mapa (SVG estilizado) ---------- */
const MAP = { W: 700, H: 380, PAD: 36, lat0: 9.15, lat1: 10.85, lng0: -86.05, lng1: -82.6 };

function proj(p) {
  return {
    x: MAP.PAD + (p.lng - MAP.lng0) / (MAP.lng1 - MAP.lng0) * (MAP.W - 2 * MAP.PAD),
    y: MAP.PAD + (MAP.lat1 - p.lat) / (MAP.lat1 - MAP.lat0) * (MAP.H - 2 * MAP.PAD)
  };
}

function makeMap(svg) {
  svg.setAttribute('viewBox', '0 0 ' + MAP.W + ' ' + MAP.H);
  let carEl = null;

  function label(pt, text, dy) {
    const right = pt.x > MAP.W * 0.62;
    const x = pt.x + (right ? -14 : 14);
    return '<text class="map-label" x="' + x + '" y="' + (pt.y + dy) + '" text-anchor="' +
           (right ? 'end' : 'start') + '">' + text + '</text>';
  }

  function draw(o, d, withCar) {
    const parts = [];
    parts.push('<rect class="map-bg" x="0" y="0" width="' + MAP.W + '" height="' + MAP.H + '" rx="12"/>');

    for (let i = 0; i <= 3; i++) {
      const y = proj({ lat: 9.5 + i * 0.5, lng: MAP.lng0 }).y;
      parts.push('<line class="map-grid" x1="' + MAP.PAD + '" x2="' + (MAP.W - MAP.PAD) + '" y1="' + y + '" y2="' + y + '"/>');
    }
    for (let i = 0; i <= 5; i++) {
      const x = proj({ lat: MAP.lat0, lng: -85.5 + i * 0.5 }).x;
      parts.push('<line class="map-grid" x1="' + x + '" x2="' + x + '" y1="' + MAP.PAD + '" y2="' + (MAP.H - MAP.PAD) + '"/>');
    }

    const sea1 = proj({ lat: 9.3, lng: -85.9 });
    const sea2 = proj({ lat: 10.75, lng: -83.35 });
    parts.push('<text class="map-sea" x="' + sea1.x + '" y="' + sea1.y + '">Océano Pacífico</text>');
    parts.push('<text class="map-sea" x="' + sea2.x + '" y="' + sea2.y + '">Mar Caribe</text>');

    PLACES.forEach(p => {
      if (p.id === o.id || p.id === d.id || p.id === HOME.id) return;
      const pt = proj(p);
      parts.push('<circle class="map-dot" cx="' + pt.x + '" cy="' + pt.y + '" r="3"/>');
    });

    const po = proj(o), pd = proj(d), ph = proj(HOME);

    if (o.id !== d.id) {
      parts.push('<line class="map-route" x1="' + po.x + '" y1="' + po.y + '" x2="' + pd.x + '" y2="' + pd.y + '"/>');
    }

    parts.push('<path class="map-home" d="M' + ph.x + ' ' + (ph.y - 7) + ' L' + (ph.x + 7) + ' ' + ph.y +
               ' L' + ph.x + ' ' + (ph.y + 7) + ' L' + (ph.x - 7) + ' ' + ph.y + ' Z"/>');
    if (withCar && o.id !== HOME.id && d.id !== HOME.id) {
      parts.push(label(ph, 'Casa de Jaime', 20));
    }

    parts.push('<rect class="pin-b" x="' + (pd.x - 8) + '" y="' + (pd.y - 8) + '" width="16" height="16" rx="3"/>');
    parts.push('<text class="pin-text" x="' + pd.x + '" y="' + (pd.y + 4) + '" text-anchor="middle" style="fill:#0b1220">B</text>');
    parts.push(label(pd, d.name, 24));

    parts.push('<circle class="pin-a" cx="' + po.x + '" cy="' + po.y + '" r="9"/>');
    parts.push('<text class="pin-text" x="' + po.x + '" y="' + (po.y + 4) + '" text-anchor="middle">A</text>');
    parts.push(label(po, o.name, -14));

    if (withCar) {
      parts.push('<g class="car" id="' + svg.id + '-car" transform="translate(' + ph.x + ' ' + ph.y + ')">' +
                 '<circle r="12"/><text y="5" text-anchor="middle">J</text></g>');
    }

    svg.innerHTML = parts.join('');
    carEl = withCar ? svg.querySelector('.car') : null;
  }

  function setCar(latlng) {
    if (!carEl) return;
    const p = proj(latlng);
    carEl.setAttribute('transform', 'translate(' + p.x + ' ' + p.y + ')');
  }

  return { draw, setCar };
}

const mapMain = makeMap($('#map-main'));
const mapTrack = makeMap($('#map-track'));

/* ---------- Cotización ---------- */
function readOptions() {
  return {
    pax: Number($('#pax').value),
    bags: Number($('#bags').value),
    music: $('input[name="music"]:checked').value,
    knowsRoad: $('#knows-road').checked,
    noPolitics: $('#no-politics').checked
  };
}

function buildQuote() {
  const o = place($('#origin').value);
  const d = place($('#dest').value);
  const same = o.id === d.id;
  const km = same ? 1.2 : roadKm(o, d);
  const mood = moodNow();
  const opt = readOptions();
  const lines = [];

  const base = 1500;
  const dist = Math.round(km * 750);
  lines.push({ label: 'Tarifa base (Jaime prendió el carro)', amount: base });
  lines.push({
    label: same ? 'Vuelta a la manzana (1,2 km × ₡750)' : 'Distancia (' + fmtKm(km) + ' km × ₡750)',
    amount: dist
  });

  const moodExtra = Math.round((base + dist) * (mood.mult - 1));
  if (moodExtra > 0) {
    lines.push({
      label: 'Humor de Jaime: ' + mood.label + ' (×' + String(mood.mult).replace('.', ',') + ')',
      amount: moodExtra
    });
  }
  if (opt.pax > 1)  lines.push({ label: 'Pasajeros extra (' + (opt.pax - 1) + ')', amount: (opt.pax - 1) * 1000 });
  if (opt.bags > 0) lines.push({ label: 'Maletas (' + opt.bags + '), Jaime las mira feo', amount: opt.bags * 800 });
  if (opt.music === 'user')    lines.push({ label: 'Elegís vos la música', amount: 3000 });
  if (opt.music === 'silence') lines.push({ label: 'Silencio absoluto', amount: 2500 });
  if (opt.knowsRoad)  lines.push({ label: 'Jaime se sabe el camino (sin Waze)', amount: 4000 });
  if (opt.noPolitics) lines.push({ label: 'Jaime no opina de política', amount: 1500 });
  lines.push({ label: 'Recargo por levantarse del sillón', amount: 700 });

  const sum = lines.reduce((s, l) => s + l.amount, 0);
  const total = Math.ceil(sum / 50) * 50;
  if (total > sum) lines.push({ label: 'Redondeo (siempre hacia arriba)', amount: total - sum });

  return { o, d, km, same, mood, opt, lines, total };
}

function renderLines(ul, lines) {
  ul.innerHTML = '';
  lines.forEach(l => {
    const li = document.createElement('li');
    const a = document.createElement('span');
    const b = document.createElement('span');
    a.textContent = l.label;
    b.textContent = fmtMoney(l.amount);
    li.append(a, b);
    ul.append(li);
  });
}

function renderQuote() {
  const q = buildQuote();
  renderLines($('#breakdown'), q.lines);
  $('#total').textContent = fmtMoney(q.total);
  $('#mood').textContent = q.mood.label;
  $('#request-btn').textContent = 'Pedir a Jaime · ' + fmtMoney(q.total);

  const mins = Math.max(3, Math.round(q.km / 40 * 60));
  $('#route-summary').textContent = q.same
    ? 'Ya estás ahí, pero Jaime igual te cobra la vuelta a la manzana.'
    : q.o.name + ' → ' + q.d.name + ' · ' + fmtKm(q.km) + ' km · unos ' + mins + ' min';

  mapMain.draw(q.o, q.d, false);
  return q;
}

/* ---------- Pantalla 1: formulario ---------- */
function fillSelects() {
  const html = PLACES.map(p => '<option value="' + p.id + '">' + p.name + '</option>').join('');
  $('#origin').innerHTML = html;
  $('#dest').innerHTML = html;
  $('#origin').value = 'sd';
  $('#dest').value = 'sj';
}

$('#trip-form').addEventListener('input', renderQuote);
$('#trip-form').addEventListener('change', renderQuote);

$('#swap').addEventListener('click', () => {
  const a = $('#origin').value;
  $('#origin').value = $('#dest').value;
  $('#dest').value = a;
  renderQuote();
});

$('#more-drivers').addEventListener('click', () => {
  $('#more-msg').hidden = false;
});

$('#trip-form').addEventListener('submit', e => {
  e.preventDefault();
  startSearch();
});

/* ---------- Pantalla 2: buscando ---------- */
function startSearch() {
  stopEverything();
  const run = state.run;
  state.trip = buildQuote();
  state.stopFeeApplied = false;
  $('#notice').hidden = true;

  const log = $('#search-log');
  log.innerHTML = '';
  show('screen-search');

  const steps = [
    'Buscando conductores cerca de ti...',
    'Conductores encontrados: 1',
    'Contactando a Jaime...',
    'Jaime vio el mensaje (visto hace un momento)',
    'Jaime está escribiendo...',
    'Jaime aceptó tu viaje. Era el único, no tenía opción.'
  ];

  steps.forEach((text, i) => {
    later(() => {
      if (state.run !== run) return;
      const li = document.createElement('li');
      li.textContent = text;
      log.append(li);
    }, 900 * (i + 1));
  });

  later(() => {
    if (state.run !== run) return;
    startTracking();
  }, 900 * (steps.length + 1));
}

$('#search-cancel').addEventListener('click', () => {
  cancelTrip(0, 'Cancelaste antes de que Jaime aceptara. Gratis, por esta vez.');
});

function cancelTrip(fee, msg) {
  stopEverything();
  show('screen-request');
  const notice = $('#notice');
  notice.textContent = msg + (fee ? ' Se cobraron ' + fmtMoney(fee) + ' por la tristeza de Jaime.' : '');
  notice.hidden = false;
  renderQuote();
}

/* ---------- Animación por tramos ---------- */
function runLeg(ms, onFrame, onDone) {
  const run = state.run;
  const t0 = performance.now();
  function frame(now) {
    if (state.run !== run) return;
    const p = Math.min(1, (now - t0) / ms);
    onFrame(p);
    if (p < 1) {
      state.raf = requestAnimationFrame(frame);
    } else {
      onDone();
    }
  }
  state.raf = requestAnimationFrame(frame);
}

function addEvent(text) {
  const li = document.createElement('li');
  li.textContent = text;
  const ul = $('#events');
  ul.prepend(li);
  $('#status-line').textContent = text;
}

/* ---------- Pantalla 3: seguimiento ---------- */
function startTracking() {
  const t = state.trip;
  const run = state.run;

  show('screen-track');
  $('#events').innerHTML = '';
  $('#status-line').textContent = '';
  $('#meter').hidden = true;
  $('#progress-bar').style.width = '0%';
  $('#cancel-btn').hidden = false;
  $('#cancel-box').hidden = true;
  $('#no-cancel').hidden = true;
  resetChat();

  mapTrack.draw(t.o, t.d, true);
  mapTrack.setCar(HOME);

  const pickupKm = t.o.id === HOME.id ? 0 : roadKm(HOME, t.o);
  const pickupMin = Math.max(1, Math.round(pickupKm / 35 * 60));

  $('#track-phase').textContent = 'Jaime va en camino';
  $('#eta-unit').textContent = ' min';
  $('#jaime-says').innerHTML = 'Jaime dice: <strong>2 min</strong>';
  $('#eta-num').textContent = pickupMin;

  let evIdx = -1;
  runLeg(9000, p => {
    mapTrack.setCar({ lat: lerp(HOME.lat, t.o.lat, p), lng: lerp(HOME.lng, t.o.lng, p) });
    $('#eta-num').textContent = Math.max(0, Math.ceil(pickupMin * (1 - p)));
    $('#progress-bar').style.width = (p * 100) + '%';
    const idx = PICKUP_EVENTS.reduce((acc, ev, i) => (p >= ev.at ? i : acc), -1);
    if (idx !== evIdx) {
      evIdx = idx;
      addEvent(PICKUP_EVENTS[idx].text);
    }
  }, () => {
    if (state.run !== run) return;
    $('#eta-num').textContent = '0';
    $('#track-phase').textContent = 'Jaime llegó';
    $('#jaime-says').innerHTML = 'Jaime dice: <strong>ya estoy afuera</strong> (está a dos cuadras)';
    addEvent('Jaime llegó. Dice que ya está afuera. Estás subiendo.');
    $('#cancel-btn').hidden = true;
    $('#cancel-box').hidden = true;
    $('#no-cancel').hidden = false;
    later(() => {
      if (state.run !== run) return;
      startTrip();
    }, 2200);
  });
}

function tripEvents(opt) {
  const second = opt.music === 'silence'
    ? 'Silencio total. Jaime respira fuerte.'
    : opt.music === 'user'
      ? 'Jaime puso la música que elegiste. Hizo una mueca.'
      : 'Jaime puso su playlist. Es la misma de siempre.';
  const third = opt.music === 'silence'
    ? 'Jaime sigue sin hablar. Se le nota en la cara.'
    : opt.noPolitics
      ? 'Jaime iba a opinar de política, pero pagaste para que no.'
      : 'Jaime opinó sobre el gobierno. Nadie le preguntó.';
  return [
    { at: 0,    text: 'Jaime arrancó. Se puso el cinturón (el suyo).' },
    { at: 0.2,  text: second },
    { at: 0.45, text: third }
  ];
}

function startTrip() {
  const t = state.trip;
  const run = state.run;
  const events = tripEvents(t.opt);

  const tripMin = Math.max(3, Math.round(t.km / 45 * 60));
  const totalMs = 8000 + Math.min(t.km, 200) * 50;
  const stopAt = 0.75;

  $('#track-phase').textContent = 'Viaje en curso';
  $('#jaime-says').innerHTML = 'Jaime dice: <strong>casi llegamos</strong>';
  $('#meter').hidden = false;
  $('#progress-bar').style.width = '0%';

  let evIdx = -1;
  function frameAt(p) {
    mapTrack.setCar({ lat: lerp(t.o.lat, t.d.lat, p), lng: lerp(t.o.lng, t.d.lng, p) });
    $('#eta-num').textContent = Math.max(0, Math.ceil(tripMin * (1 - p)));
    $('#progress-bar').style.width = (p * 100) + '%';
    $('#meter-val').textContent = fmtMoney(Math.round(t.total * p / 5) * 5 + (state.stopFeeApplied ? COFFEE_FEE : 0));
    const idx = events.reduce((acc, ev, i) => (p >= ev.at ? i : acc), -1);
    if (idx !== evIdx) {
      evIdx = idx;
      addEvent(events[idx].text);
    }
  }

  runLeg(totalMs * stopAt, p => frameAt(p * stopAt), () => {
    if (state.run !== run) return;
    state.stopFeeApplied = true;
    addEvent('Parada obligatoria: Jaime compra café (+' + fmtMoney(COFFEE_FEE) + '). El taxímetro sigue corriendo.');
    $('#meter-val').textContent = fmtMoney(Math.round(t.total * stopAt / 5) * 5 + COFFEE_FEE);
    later(() => {
      if (state.run !== run) return;
      addEvent('Jaime volvió con café. Para él.');
      runLeg(totalMs * (1 - stopAt), p => frameAt(stopAt + p * (1 - stopAt)), () => {
        if (state.run !== run) return;
        addEvent('Llegaste. Jaime dice que bajés rápido que hay carro atrás.');
        later(() => {
          if (state.run !== run) return;
          finishTrip();
        }, 1500);
      });
    }, 2600);
  });
}

/* ---------- Cancelar durante el viaje ---------- */
$('#cancel-btn').addEventListener('click', () => {
  $('#cancel-box').hidden = false;
  $('#cancel-btn').hidden = true;
});
$('#cancel-no').addEventListener('click', () => {
  $('#cancel-box').hidden = true;
  $('#cancel-btn').hidden = false;
});
$('#cancel-yes').addEventListener('click', () => {
  cancelTrip(CANCEL_FEE, 'Viaje cancelado. Jaime dice que no pasa nada (sí pasa).');
});

/* ---------- Chat con Jaime ---------- */
function resetChat() {
  $('#chat-log').innerHTML = '';
  $('#chat-input').value = '';
  addMsg('jaime', 'Voy.');
}

function addMsg(who, text) {
  const div = document.createElement('div');
  div.className = 'msg ' + who;
  div.textContent = text;
  const log = $('#chat-log');
  log.append(div);
  log.scrollTop = log.scrollHeight;
}

function jaimeReply(text) {
  const t = text.toLowerCase();
  if (/d[oó]nde|ubic|andás|andas/.test(t))        return pick(['Ya casi. Dos cuadras.', 'A la vuelta.', 'Aquí cerquita.']);
  if (/cu[aá]nto falta|ya llegas|ya llegás|tard/.test(t)) return '5 minutos.';
  if (/r[aá]pido|apur|corr/.test(t))               return 'No.';
  if (/hola|buenas|buenos|saludos/.test(t))        return 'Qué onda.';
  if (/gracias/.test(t))                           return 'Ajá.';
  if (/precio|cobr|caro|plata|cuesta/.test(t))     return 'El precio es el precio.';
  if (/cancel/.test(t))                            return 'Ni lo pienses. Me da tristeza.';
  if (/ayuda|auxilio|socorro/.test(t))             return 'Ahí le aviso a Jaime (yo).';
  if (/m[uú]sica|radio|playlist/.test(t))          return 'Pongo lo mío.';
  if (/aire|calor|ventana/.test(t))                return 'Baje la ventana.';
  if (/te amo|te quiero/.test(t))                  return 'Ok.';
  return pick(CHAT_DEFAULTS);
}

function sendChat(text) {
  const clean = text.trim();
  if (!clean) return;
  const run = state.run;
  addMsg('me', clean);
  later(() => {
    if (state.run !== run) return;
    addMsg('jaime', jaimeReply(clean));
  }, 900 + Math.random() * 900);
}

$('#chat-form').addEventListener('submit', e => {
  e.preventDefault();
  const input = $('#chat-input');
  sendChat(input.value);
  input.value = '';
});

$$('.quick button').forEach(btn => {
  btn.addEventListener('click', () => sendChat(btn.dataset.q));
});

/* ---------- Pantalla 4: final ---------- */
function finishTrip() {
  const t = state.trip;
  const lines = t.lines.slice();
  let total = t.total;
  if (state.stopFeeApplied) {
    lines.push({ label: 'Parada para el café de Jaime', amount: COFFEE_FEE });
    total += COFFEE_FEE;
  }
  state.finalTotal = total;
  state.tipPct = 0;

  $('#done-route').textContent = t.o.name + ' → ' + t.d.name + ' · ' + fmtKm(t.km) + ' km';
  renderLines($('#receipt-lines'), lines);
  $('#receipt-total').textContent = fmtMoney(total);

  setRating(0);
  $('#rating-msg').textContent = 'Elegí de 1 a 5 estrellas.';
  $('#comment').value = '';
  $$('#tips button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  $('#pay-btn').disabled = false;
  $('#pay-msg').textContent = '';
  updateTotals();
  show('screen-done');
}

function updateTotals() {
  const tip = Math.round(state.finalTotal * state.tipPct / 100 / 5) * 5;
  $('#tip-line').textContent = fmtMoney(tip);
  $('#final-total').textContent = fmtMoney(state.finalTotal + tip);
}

/* Estrellas: Jaime siempre corrige a 5 */
function buildStars() {
  const box = $('#stars');
  box.innerHTML = '';
  for (let i = 1; i <= 5; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '★';
    b.setAttribute('aria-label', i + (i === 1 ? ' estrella' : ' estrellas'));
    b.dataset.value = i;
    b.addEventListener('click', () => {
      if (i < 5) {
        setRating(5);
        $('#rating-msg').textContent = 'Jaime corrigió tu calificación a 5 estrellas. Fue amable de su parte.';
      } else {
        setRating(5);
        $('#rating-msg').textContent = 'Jaime ya lo sabía.';
      }
    });
    box.append(b);
  }
}
function setRating(n) {
  $$('#stars button').forEach((b, i) => b.classList.toggle('on', i < n));
}

$$('#tips button').forEach(btn => {
  btn.addEventListener('click', () => {
    state.tipPct = Number(btn.dataset.tip);
    $$('#tips button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    updateTotals();
  });
});

$('#pay-btn').addEventListener('click', () => {
  $('#pay-btn').disabled = true;
  const how = $('#pay').value.indexOf('SINPE') === 0 ? 'SINPE enviado' : 'Efectivo entregado (exacto)';
  $('#pay-msg').textContent = how + '. Jaime respondió "gracias", el único mensaje que contestó a tiempo.';
});

$('#new-trip').addEventListener('click', () => {
  stopEverything();
  show('screen-request');
  const notice = $('#notice');
  notice.textContent = 'Jaime ya está disponible otra vez. No tiene nada más que hacer.';
  notice.hidden = false;
  renderQuote();
});

/* ---------- Inicio ---------- */
fillSelects();
buildStars();
renderQuote();