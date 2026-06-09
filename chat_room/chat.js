'use strict';

// ── Sound engine (Web Audio API) ───────────────────────────────────────────
let _ctx = null;
function ac() {
  if (!_ctx) _ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (_ctx.state === 'suspended') _ctx.resume();
  return _ctx;
}

function tone(freq, dur, type = 'square', vol = 0.08, start = 0) {
  try {
    const ctx  = ac();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
    gain.gain.setValueAtTime(vol, ctx.currentTime + start);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    osc.start(ctx.currentTime + start);
    osc.stop(ctx.currentTime + start + dur + 0.01);
  } catch (_) {}
}

function sfxKey()     { tone(1200, 0.03, 'square', 0.04); }
function sfxSend()    { tone(880, 0.04, 'square', 0.06); tone(1100, 0.06, 'square', 0.06, 0.04); }
function sfxReceive() { tone(440, 0.06, 'sine', 0.07); tone(660, 0.08, 'sine', 0.07, 0.07); }
function sfxSystem()  { tone(200, 0.12, 'sawtooth', 0.06); tone(150, 0.1, 'sawtooth', 0.05, 0.1); }

function sfxBoot() {
  [220,330,440,550,660,880].forEach((f, i) =>
    tone(f, 0.12, 'square', 0.05, i * 0.09));
}

// ── Matrix rain ────────────────────────────────────────────────────────────
const rainCanvas = document.getElementById('rain');
const rctx = rainCanvas.getContext('2d');
const CHARS = 'ｦｧｨｩｪｫｬｭｮｯｰｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789ABCDEF><{}[]|/\\';
let drops = [];
const CELL = 16;

function initRain() {
  rainCanvas.width  = window.innerWidth;
  rainCanvas.height = window.innerHeight;
  const cols = Math.floor(rainCanvas.width / CELL);
  drops = Array.from({ length: cols }, () => Math.random() * -rainCanvas.height / CELL | 0);
}

function drawRain() {
  rctx.fillStyle = 'rgba(1,8,1,0.05)';
  rctx.fillRect(0, 0, rainCanvas.width, rainCanvas.height);

  for (let i = 0; i < drops.length; i++) {
    const ch = CHARS[Math.random() * CHARS.length | 0];
    const bright = Math.random() > 0.92;
    rctx.fillStyle = bright ? '#aaffaa' : '#00ff41';
    rctx.font = `${CELL}px monospace`;
    rctx.fillText(ch, i * CELL, drops[i] * CELL);
    if (drops[i] * CELL > rainCanvas.height && Math.random() > 0.975) drops[i] = 0;
    drops[i]++;
  }
}

initRain();
window.addEventListener('resize', initRain);
setInterval(drawRain, 50);

// ── Typewriter ─────────────────────────────────────────────────────────────
function typewrite(el, html, speed = 18) {
  const chars = [...html];
  let i = 0;
  let inside = false;
  el.innerHTML = '';
  return new Promise(resolve => {
    const tick = setInterval(() => {
      if (i >= chars.length) { clearInterval(tick); resolve(); return; }
      // skip HTML tags instantly so we don't print < span > etc.
      if (chars[i] === '<') inside = true;
      if (inside) {
        el.innerHTML += chars[i];
        if (chars[i] === '>') inside = false;
      } else {
        el.innerHTML += chars[i];
      }
      i++;
    }, 1000 / speed);
  });
}

// ── DOM refs ───────────────────────────────────────────────────────────────
const nameOverlay = document.getElementById('name-overlay');
const nameInput   = document.getElementById('name-input');
const terminal    = document.getElementById('terminal');
const messagesEl  = document.getElementById('messages');
const statusBar   = document.getElementById('status-bar');
const msgInput    = document.getElementById('msg-input');
const sendBtn     = document.getElementById('send-btn');
const userTag     = document.getElementById('user-tag');

// ── Connection state helpers ───────────────────────────────────────────────
function setStatus(text, cls = '') {
  statusBar.textContent = text;
  statusBar.className = cls;
}

function setInputEnabled(on) {
  msgInput.disabled = !on;
  sendBtn.disabled  = !on;
}

// ── Username handling ──────────────────────────────────────────────────────
let username = '';

function sanitiseName(s) {
  // Strip control chars only — allow Unicode letters (Chinese, etc.)
  return s.trim().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 24);
}

function showTerminal() {
  nameOverlay.classList.add('hidden');
  terminal.classList.remove('hidden');
  userTag.textContent = `USER: ${username.toUpperCase()}`;
  sfxBoot();
  connect();
}

nameOverlay.classList.remove('hidden');
setTimeout(() => nameInput.focus(), 300);

nameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const n = sanitiseName(nameInput.value);
    if (!n) return;
    username = n;
    showTerminal();
  }
});

// ── Message rendering ──────────────────────────────────────────────────────
function fmtTime(isoStr) {
  try {
    const d = new Date(isoStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (_) { return '??:??'; }
}

function appendMsg(msg, animate = false) {
  const row = document.createElement('div');
  row.className = 'msg-row';

  const tsEl = document.createElement('span');
  tsEl.className = 'ts';
  tsEl.textContent = `[${fmtTime(msg.timestamp)}]`;

  const unEl = document.createElement('span');
  unEl.className = 'uname';
  unEl.textContent = ` ${msg.username}`;

  const arEl = document.createElement('span');
  arEl.className = 'arrow';
  arEl.textContent = ' > ';

  const txtNode = document.createTextNode('');

  row.append(tsEl, unEl, arEl, txtNode);
  messagesEl.appendChild(row);

  if (animate) {
    sfxReceive();
    let i = 0;
    const text = msg.text;
    const tick = setInterval(() => {
      if (i >= text.length) { clearInterval(tick); return; }
      txtNode.data += text[i++];
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }, 1000 / 22);
  } else {
    txtNode.data = msg.text;
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
}

function appendSystem(text) {
  const row = document.createElement('div');
  row.className = 'msg-row system';
  row.textContent = `// ${text}`;
  messagesEl.appendChild(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  sfxSystem();
}

// ── WebSocket ──────────────────────────────────────────────────────────────
let ws;
let reconnectTimer;

function connect() {
  setStatus('CONNECTING…');
  setInputEnabled(false);

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.addEventListener('open', () => {
    appendSystem('UPLINK ESTABLISHED');
  });

  ws.addEventListener('message', e => {
    let data;
    try { data = JSON.parse(e.data); } catch (_) { return; }

    if (data.type === 'history') {
      messagesEl.innerHTML = '';
      data.messages.forEach(m => appendMsg(m, false));
      appendSystem('END OF TRANSMISSION LOG');
      setStatus('CONNECTED', 'ok');
      setInputEnabled(true);
    } else if (data.type === 'message') {
      appendMsg(data, true);
    }
  });

  ws.addEventListener('close', () => {
    setStatus('UPLINK LOST — RECONNECTING…', 'error');
    setInputEnabled(false);
    appendSystem('UPLINK LOST — RECONNECTING...');
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 3000);
  });

  ws.addEventListener('error', () => ws.close());
}

// ── Send ───────────────────────────────────────────────────────────────────
function sendMessage() {
  const text = msgInput.value.trim();
  if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ username, text }));
  msgInput.value = '';
  sfxSend();
}

sendBtn.addEventListener('click', sendMessage);
msgInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); sendMessage(); }
  else sfxKey();
});
