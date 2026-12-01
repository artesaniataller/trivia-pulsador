// Trivia con pulsador — servidor (corre en la PC)
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const os = require('os');
const QRCode = require('qrcode');

const PUERTO = 3000;
const CANT_PREGUNTAS = 10;
const TIEMPO = 10000;        // ventana para pulsar (ms)
const TIEMPO_RESP = 5000;    // tiempo para elegir A/B/C después de pulsar
const LECTURA = 1500;        // pulsadores bloqueados mientras aparece la pregunta
const PENALIZACION = 1500;   // castigo por pulsar antes de tiempo
const PAUSA_REVELADO = 4000; // tiempo mostrando la respuesta antes de pasar

const PUNTOS_BASE = 100;     // respuesta correcta
const BONUS_SEG = 10;        // + por cada segundo que sobraba al pulsar
const PUNTOS_REBOTE = 50;    // correcta después de que el otro falló
const RESTA_ERROR = 50;      // pulsar y errar

const ARCHIVO = path.join(__dirname, 'public', 'preguntas.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (_, res) => res.sendFile(path.join(__dirname, 'public', 'pantalla.html')));
app.get(['/j1', '/j2'], (_, res) => res.sendFile(path.join(__dirname, 'public', 'jugador.html')));

function ipLocal() {
  // prioriza la red de casa (192.168.x.x) y descarta adaptadores virtuales (VirtualBox, WSL, VPN...)
  const virtual = /virtual|vbox|vmware|vethernet|wsl|hyper-v|docker|tailscale|zerotier|loopback/i;
  const ips = [];
  for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
    for (const i of lista || []) {
      if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254')) ips.push({ nombre, ip: i.address });
    }
  }
  const puntaje = x => (virtual.test(x.nombre) ? 0 : 10) + (x.ip.startsWith('192.168.') ? 3 : x.ip.startsWith('10.') ? 2 : 1);
  ips.sort((a, b) => puntaje(b) - puntaje(a));
  return ips.length ? ips[0].ip : 'localhost';
}
app.get('/info', (_, res) => res.json({ ip: ipLocal(), puerto: PUERTO }));
app.get('/qr/:j(j1|j2).svg', async (req, res) => {
  const url = `http://${ipLocal()}:${PUERTO}/${req.params.j}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0d1530', light: '#ffffff' } });
  res.type('image/svg+xml').send(svg);
});

// ---------- preguntas ----------
function validar(lista) {
  if (!Array.isArray(lista)) throw new Error('El JSON tiene que ser un array [ ... ]');
  const ok = lista.filter(q =>
    q && typeof q.pregunta === 'string' &&
    Array.isArray(q.opciones) && q.opciones.length === 3 &&
    Number.isInteger(q.correcta) && q.correcta >= 0 && q.correcta <= 2);
  if (ok.length === 0) throw new Error('No hay ninguna pregunta válida');
  return ok;
}
function mezclar(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function prepararPartida() {
  const todas = validar(JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')));
  return mezclar(todas).slice(0, CANT_PREGUNTAS).map(q => {
    // mezcla las opciones para que la correcta no quede siempre en el mismo lugar
    const orden = mezclar([0, 1, 2]);
    return { ...q, opciones: orden.map(i => q.opciones[i]), correcta: orden.indexOf(q.correcta) };
  });
}

app.post('/preguntas', (req, res) => {
  try {
    const ok = validar(req.body);
    fs.writeFileSync(ARCHIVO, JSON.stringify(ok, null, 2), 'utf8');
    reiniciar();
    res.json({ ok: true, cantidad: ok.length });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ---------- estado del juego ----------
let st;
let timer = null;
const conectados = { j1: 0, j2: 0, pantalla: 0 };

function reiniciar() {
  clearTimeout(timer);
  let preguntas = [];
  let error = null;
  try { preguntas = prepararPartida(); } catch (e) { error = e.message; }
  st = {
    fase: 'espera', idx: -1, preguntas, error,
    puntos: [0, 0], turno: null, bloqueado: [false, false], penal: [0, 0],
    descartadas: [], elegida: null, finTimer: 0, finResp: 0, restante: TIEMPO, resultado: null,
  };
  emitir();
}

function pub() {
  const q = st.preguntas[st.idx];
  return {
    fase: st.fase, idx: st.idx, total: st.preguntas.length, error: st.error,
    puntos: st.puntos, turno: st.turno, bloqueado: st.bloqueado, penal: st.penal,
    descartadas: st.descartadas, elegida: st.elegida,
    finTimer: st.finTimer, finResp: st.finResp, restante: st.restante,
    tiempo: TIEMPO, tiempoResp: TIEMPO_RESP,
    pregunta: q ? { texto: q.pregunta, opciones: q.opciones, imagen: q.imagen || '', emoji: q.emoji || '', categoria: q.categoria || '' } : null,
    correcta: st.fase === 'revelado' ? q.correcta : null,
    resultado: st.resultado, conectados, ahora: Date.now(),
  };
}
function emitir(evento) { io.emit('estado', { ...pub(), evento: evento || null }); }

function siguiente() {
  clearTimeout(timer);
  if (st.preguntas.length === 0) return emitir();
  st.idx++;
  if (st.idx >= st.preguntas.length) { st.fase = 'final'; return emitir('final'); }
  Object.assign(st, {
    fase: 'lectura', turno: null, bloqueado: [false, false], penal: [0, 0],
    descartadas: [], elegida: null, restante: TIEMPO, resultado: null, finTimer: 0,
  });
  emitir('pregunta');
  timer = setTimeout(abrir, LECTURA);
}

function abrir() {
  st.fase = 'abierto';
  st.turno = null;
  st.finTimer = Date.now() + st.restante;
  emitir('abierto');
  clearTimeout(timer);
  timer = setTimeout(() => revelar({ tipo: 'tiempo' }), st.restante);
}

function buzz(p) {
  const ahora = Date.now();
  if (st.fase === 'lectura') {           // salida en falso
    st.penal[p] = ahora + LECTURA + PENALIZACION;
    return emitir('penal');
  }
  if (st.fase !== 'abierto' || st.bloqueado[p] || ahora < st.penal[p]) return;
  clearTimeout(timer);
  st.restante = Math.max(0, st.finTimer - ahora);
  st.turno = p;
  st.fase = 'respondiendo';
  st.finResp = ahora + TIEMPO_RESP;
  emitir('buzz');
  timer = setTimeout(() => responder(p, null), TIEMPO_RESP);
}

function responder(p, op) {
  if (st.fase !== 'respondiendo' || st.turno !== p) return;
  if (op !== null && (st.descartadas.includes(op) || op < 0 || op > 2)) return;
  clearTimeout(timer);
  const q = st.preguntas[st.idx];
  st.elegida = op;
  if (op === q.correcta) {
    const rebote = st.bloqueado.some(Boolean);
    const pts = rebote ? PUNTOS_REBOTE : PUNTOS_BASE + Math.round(st.restante / 1000) * BONUS_SEG;
    st.puntos[p] += pts;
    return revelar({ tipo: 'acierto', jugador: p, pts });
  }
  st.puntos[p] -= RESTA_ERROR;
  st.bloqueado[p] = true;
  if (op !== null) st.descartadas.push(op);
  const otro = 1 - p;
  if (!st.bloqueado[otro]) {
    // rebote: el rival puede contestar entre las opciones que quedan
    st.restante = Math.max(st.restante, 3000);
    emitir('error');
    return abrir();
  }
  revelar({ tipo: 'error', jugador: p, pts: -RESTA_ERROR });
}

function revelar(resultado) {
  clearTimeout(timer);
  st.fase = 'revelado';
  st.turno = null;
  st.resultado = resultado;
  emitir('revelado');
  timer = setTimeout(siguiente, PAUSA_REVELADO);
}

// ---------- sockets ----------
io.on('connection', socket => {
  let rol = null;
  socket.on('hola', r => {
    if (!['j1', 'j2', 'pantalla'].includes(r)) return;
    rol = r;
    conectados[rol]++;
    emitir();
  });
  socket.on('disconnect', () => { if (rol) { conectados[rol]--; emitir(); } });
  socket.on('buzz', p => { if (p === 0 || p === 1) buzz(p); });
  socket.on('responder', ({ p, op }) => { if (p === 0 || p === 1) responder(p, op); });
  socket.on('control', accion => {
    if (accion === 'siguiente' && ['espera', 'revelado'].includes(st.fase)) siguiente();
    if (accion === 'reiniciar') reiniciar();
  });
});

reiniciar();
server.listen(PUERTO, '0.0.0.0', () => {
  const ip = ipLocal();
  console.log('\n  TRIVIA lista\n');
  console.log(`  Pantalla de juego:  http://localhost:${PUERTO}`);
  console.log(`  Jugador 1 (celu):   http://${ip}:${PUERTO}/j1`);
  console.log(`  Jugador 2 (celu):   http://${ip}:${PUERTO}/j2\n`);
});
