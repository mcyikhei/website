const http = require('http');
const fs   = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const ROOT        = path.join(__dirname, 'games');
const CHAT_ROOT   = path.join(__dirname, 'chat_room');
const PORT        = 8080;
const LOG_FILE    = path.join(__dirname, 'chat_log.txt');
const SCORES_FILE = path.join(__dirname, 'scores.json');
const MAX_MSGS    = 50;
const MAX_SCORES  = 10;
const ALLOWED_GAMES = ['tetris', 'zombie-shooter', '2048'];

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options':    'nosniff',
  'X-Frame-Options':           'SAMEORIGIN',
  'Referrer-Policy':           'strict-origin-when-cross-origin',
  'Cache-Control':             'no-store',
};

const MIME = {
  '.html': 'text/html',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.gif':  'image/gif',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3':  'audio/mpeg',
  '.ogg':  'audio/ogg',
  '.wav':  'audio/wav',
  '.mp4':  'video/mp4',
  '.webm': 'video/webm',
  '.ttf':  'font/ttf',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
};

// ── Scores ──────────────────────────────────────────────────────────────────
function loadAllScores() {
  try { return JSON.parse(fs.readFileSync(SCORES_FILE, 'utf8')); }
  catch (_) { return {}; }
}

function saveAllScores(data) {
  fs.writeFileSync(SCORES_FILE, JSON.stringify(data, null, 2));
}

// ── Chat history ────────────────────────────────────────────────────────────
let messages = [];

function parseLine(line) {
  // Format: [ISO_TS] USERNAME: text
  const m = line.match(/^\[([^\]]+)\] ([^:]+): (.+)$/);
  if (!m) return null;
  return { timestamp: m[1], username: m[2], text: m[3] };
}

function loadHistory() {
  try {
    const lines = fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n').filter(Boolean);
    messages = lines.slice(-MAX_MSGS).map(parseLine).filter(Boolean);
  } catch (_) {}
}

loadHistory();

// ── HTTP server ─────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);

  // ── Scores API ────────────────────────────────────────────────────────────
  if (urlPath.startsWith('/api/scores/')) {
    const game = urlPath.slice('/api/scores/'.length);
    const apiHeaders = { 'Content-Type': 'application/json', ...SECURITY_HEADERS };

    if (!ALLOWED_GAMES.includes(game)) {
      res.writeHead(400, apiHeaders);
      return res.end(JSON.stringify({ error: 'Unknown game' }));
    }

    if (req.method === 'GET') {
      const data = loadAllScores();
      res.writeHead(200, apiHeaders);
      return res.end(JSON.stringify({ scores: data[game] || [] }));
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; if (body.length > 2048) body = body.slice(0, 2048); });
      req.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(body); } catch (_) {
          res.writeHead(400, apiHeaders);
          return res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }

        const { name, score } = parsed;
        if (typeof name !== 'string' || typeof score !== 'number'
            || !Number.isFinite(score) || score < 0 || !Number.isInteger(score)) {
          res.writeHead(400, apiHeaders);
          return res.end(JSON.stringify({ error: 'Invalid data' }));
        }

        const cleanName = name.replace(/[<>&"]/g, '').trim().slice(0, 24) || 'PLAYER';
        const entry = { name: cleanName, score, date: new Date().toLocaleDateString('en-GB') };
        if (game === 'zombie-shooter') {
          if (Number.isInteger(parsed.round) && parsed.round >= 0) entry.round = parsed.round;
          if (Number.isInteger(parsed.kills) && parsed.kills >= 0) entry.kills = parsed.kills;
        }

        const data = loadAllScores();
        if (!data[game]) data[game] = [];
        data[game].push(entry);
        data[game].sort((a, b) => b.score - a.score);
        data[game] = data[game].slice(0, MAX_SCORES);
        saveAllScores(data);

        res.writeHead(200, apiHeaders);
        return res.end(JSON.stringify({ ok: true, scores: data[game] }));
      });
      return;
    }

    res.writeHead(405, apiHeaders);
    return res.end(JSON.stringify({ error: 'Method not allowed' }));
  }

  // ── Static files ──────────────────────────────────────────────────────────
  // Route /chat and /chat/* to the chat_room directory
  let filePath, safeRoot;
  if (urlPath === '/chat' || urlPath.startsWith('/chat/')) {
    const sub = urlPath.slice(5) || '/';
    filePath = path.join(CHAT_ROOT, sub === '/' ? 'index.html' : sub);
    safeRoot = CHAT_ROOT;
  } else {
    filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
    safeRoot = ROOT;
  }

  if (!filePath.startsWith(safeRoot)) {
    res.writeHead(403, { ...SECURITY_HEADERS });
    return res.end('Forbidden');
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/html', ...SECURITY_HEADERS });
      return res.end('<h1>404 – Not Found</h1>');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', ...SECURITY_HEADERS });
    res.end(data);
  });
});

// ── WebSocket server ────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', ws => {
  // Send chat history to the new client
  ws.send(JSON.stringify({ type: 'history', messages }));

  ws.on('message', raw => {
    let parsed;
    try { parsed = JSON.parse(raw); } catch (_) { return; }

    const { username, text } = parsed;
    if (!username || !text || typeof username !== 'string' || typeof text !== 'string') return;

    const cleanUser = username.slice(0, 24).replace(/[\x00-\x1f\x7f]/g, '').trim();
    const cleanText = text.slice(0, 500);
    if (!cleanUser || !cleanText) return;

    const ts  = new Date().toISOString();
    const msg = { username: cleanUser, text: cleanText, timestamp: ts };

    // Persist to log (never trimmed)
    fs.appendFile(LOG_FILE, `[${ts}] ${cleanUser}: ${cleanText}\n`, () => {});

    // Update sliding window
    messages.push(msg);
    if (messages.length > MAX_MSGS) messages.shift();

    // Broadcast to all connected clients
    const payload = JSON.stringify({ type: 'message', ...msg });
    wss.clients.forEach(c => { if (c.readyState === 1) c.send(payload); });
  });

  ws.on('error', () => {});
});

server.listen(PORT, () => {
  console.log(`Lemonade Lab running at http://localhost:${PORT}`);
});
