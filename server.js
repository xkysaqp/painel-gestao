const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const PUBLIC_DIR = path.join(ROOT, 'public');

const DEFAULT_DATA = {
  stock: [],
  people: [],
  debts: [],
  activity: [],
  settings: { panelName: 'Painel Gestão', defaultDDD: '11' }
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readDB() {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    writeDB(DEFAULT_DATA);
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
  try {
    return { ...DEFAULT_DATA, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
  } catch {
    writeDB(DEFAULT_DATA);
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
}

function writeDB(data) {
  ensureDataDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function gid() {
  return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

function logActivity(db, type, description, icon, color) {
  db.activity.unshift({ id: gid(), type, description, icon, color, date: new Date().toISOString() });
  db.activity = db.activity.slice(0, 50);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

function send(res, status, data) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': typeof data === 'string' && !data.startsWith('{') ? 'text/plain' : 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

function serveStatic(req, res) {
  let filePath = path.join(PUBLIC_DIR, req.pathname === '/' ? 'index.html' : req.pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'Forbidden' });

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (req.pathname !== '/' && !path.extname(req.pathname)) {
        return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
          if (e2) return send(res, 404, { error: 'Not found' });
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
        });
      }
      return send(res, 404, { error: 'Not found' });
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

async function handleApi(req, res, pathname) {
  const parts = pathname.split('/').filter(Boolean);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  try {
    if (parts[0] === 'data' && req.method === 'GET') {
      return send(res, 200, readDB());
    }

    if (parts[0] === 'data' && req.method === 'PUT') {
      const incoming = await readBody(req);
      const db = readDB();
      const merged = {
        stock: Array.isArray(incoming.stock) ? incoming.stock : db.stock,
        people: Array.isArray(incoming.people) ? incoming.people : db.people,
        debts: Array.isArray(incoming.debts) ? incoming.debts : db.debts,
        activity: Array.isArray(incoming.activity) ? incoming.activity : db.activity,
        settings: { ...db.settings, ...(incoming.settings || {}) }
      };
      writeDB(merged);
      return send(res, 200, { ok: true, data: merged });
    }

    if (parts[0] === 'stock' && parts.length === 1 && req.method === 'POST') {
      const { name, quantity, category, minAlert } = await readBody(req);
      if (!name?.trim()) return send(res, 400, { error: 'Nome obrigatório' });
      const db = readDB();
      const item = {
        id: gid(), name: name.trim(),
        quantity: Math.max(0, parseInt(quantity, 10) || 0),
        category: (category || '').trim(),
        minAlert: Math.max(0, parseInt(minAlert, 10) || 0),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      db.stock.push(item);
      logActivity(db, 'stock-add', `Estoque: ${item.name} (${item.quantity} un.)`, 'fa-gift', 'gold');
      writeDB(db);
      return send(res, 200, { ok: true, item, data: db });
    }

    if (parts[0] === 'stock' && parts.length === 2 && req.method === 'PATCH') {
      const db = readDB();
      const item = db.stock.find(s => s.id === parts[1]);
      if (!item) return send(res, 404, { error: 'Item não encontrado' });
      const { name, quantity, category, minAlert, delta } = await readBody(req);
      if (name !== undefined) item.name = String(name).trim();
      if (category !== undefined) item.category = String(category).trim();
      if (minAlert !== undefined) item.minAlert = Math.max(0, parseInt(minAlert, 10) || 0);
      if (delta !== undefined) {
        const change = parseInt(delta, 10);
        if (isNaN(change)) return send(res, 400, { error: 'Delta inválido' });
        item.quantity = Math.max(0, item.quantity + change);
        const action = change < 0 ? 'usou' : 'adicionou';
        logActivity(db, 'stock-change', `${item.name}: ${action} ${Math.abs(change)} → ${item.quantity} restantes`, change < 0 ? 'fa-minus' : 'fa-plus', change < 0 ? 'blue' : 'emerald');
      } else if (quantity !== undefined) {
        item.quantity = Math.max(0, parseInt(quantity, 10) || 0);
        logActivity(db, 'stock-set', `${item.name}: estoque definido para ${item.quantity}`, 'fa-pen', 'purple');
      }
      item.updatedAt = new Date().toISOString();
      writeDB(db);
      return send(res, 200, { ok: true, item, data: db });
    }

    if (parts[0] === 'stock' && parts.length === 2 && req.method === 'DELETE') {
      const db = readDB();
      const item = db.stock.find(s => s.id === parts[1]);
      if (!item) return send(res, 404, { error: 'Item não encontrado' });
      db.stock = db.stock.filter(s => s.id !== parts[1]);
      logActivity(db, 'stock-del', `Removido: ${item.name}`, 'fa-trash', 'rose');
      writeDB(db);
      return send(res, 200, { ok: true, data: db });
    }

    if (parts[0] === 'people' && parts.length === 1 && req.method === 'POST') {
      const { name, phone, notes, color } = await readBody(req);
      if (!name?.trim()) return send(res, 400, { error: 'Nome obrigatório' });
      const db = readDB();
      const person = {
        id: gid(), name: name.trim(),
        phone: (phone || '').replace(/\D/g, ''),
        notes: (notes || '').trim(),
        color: color || 'emerald',
        createdAt: new Date().toISOString()
      };
      db.people.push(person);
      logActivity(db, 'person-add', `Pessoa: ${person.name}`, 'fa-user-plus', 'purple');
      writeDB(db);
      return send(res, 200, { ok: true, person, data: db });
    }

    if (parts[0] === 'people' && parts.length === 2 && req.method === 'PATCH') {
      const db = readDB();
      const person = db.people.find(p => p.id === parts[1]);
      if (!person) return send(res, 404, { error: 'Pessoa não encontrada' });
      const { name, phone, notes, color } = await readBody(req);
      if (name !== undefined) person.name = String(name).trim();
      if (phone !== undefined) person.phone = String(phone).replace(/\D/g, '');
      if (notes !== undefined) person.notes = String(notes).trim();
      if (color !== undefined) person.color = color;
      writeDB(db);
      return send(res, 200, { ok: true, person, data: db });
    }

    if (parts[0] === 'people' && parts.length === 2 && req.method === 'DELETE') {
      const db = readDB();
      const person = db.people.find(p => p.id === parts[1]);
      if (!person) return send(res, 404, { error: 'Pessoa não encontrada' });
      db.people = db.people.filter(p => p.id !== parts[1]);
      db.debts = db.debts.filter(d => d.personId !== parts[1]);
      logActivity(db, 'person-del', `Removido: ${person.name}`, 'fa-trash', 'rose');
      writeDB(db);
      return send(res, 200, { ok: true, data: db });
    }

    if (parts[0] === 'debts' && parts.length === 1 && req.method === 'POST') {
      const { personId, name, value, desc } = await readBody(req);
      const db = readDB();
      let debtorName = name?.trim();
      if (personId) {
        const person = db.people.find(p => p.id === personId);
        if (person) debtorName = person.name;
      }
      if (!debtorName) return send(res, 400, { error: 'Nome obrigatório' });
      const amount = parseFloat(value);
      if (isNaN(amount) || amount <= 0) return send(res, 400, { error: 'Valor inválido' });
      const debt = {
        id: gid(), personId: personId || null, name: debtorName,
        color: db.people.find(p => p.id === personId)?.color || 'emerald',
        entries: [{ id: gid(), type: 'debt', value: amount, desc: (desc || 'Dívida inicial').trim(), date: new Date().toISOString() }],
        createdAt: new Date().toISOString()
      };
      db.debts.push(debt);
      logActivity(db, 'debt-add', `${debtorName}: R$ ${amount.toFixed(2)} em aberto`, 'fa-file-invoice-dollar', 'emerald');
      writeDB(db);
      return send(res, 200, { ok: true, debt, data: db });
    }

    if (parts[0] === 'debts' && parts.length === 3 && parts[2] === 'entry' && req.method === 'POST') {
      const { type, value, desc } = await readBody(req);
      if (!['debt', 'payment'].includes(type)) return send(res, 400, { error: 'Tipo inválido' });
      const amount = parseFloat(value);
      if (isNaN(amount) || amount <= 0) return send(res, 400, { error: 'Valor inválido' });
      const db = readDB();
      const debt = db.debts.find(d => d.id === parts[1]);
      if (!debt) return send(res, 404, { error: 'Dívida não encontrada' });
      debt.entries.push({ id: gid(), type, value: amount, desc: (desc || (type === 'debt' ? 'Dívida' : 'Pagamento')).trim(), date: new Date().toISOString() });
      const label = type === 'debt' ? `+R$ ${amount.toFixed(2)}` : `pagou R$ ${amount.toFixed(2)}`;
      logActivity(db, type === 'debt' ? 'debt-inc' : 'payment', `${debt.name}: ${label}`, type === 'debt' ? 'fa-arrow-up' : 'fa-check', type === 'debt' ? 'rose' : 'emerald');
      writeDB(db);
      return send(res, 200, { ok: true, debt, data: db });
    }

    if (parts[0] === 'debts' && parts.length === 2 && req.method === 'DELETE') {
      const db = readDB();
      const debt = db.debts.find(d => d.id === parts[1]);
      if (!debt) return send(res, 404, { error: 'Dívida não encontrada' });
      db.debts = db.debts.filter(d => d.id !== parts[1]);
      logActivity(db, 'debt-del', `Dívida removida: ${debt.name}`, 'fa-trash', 'rose');
      writeDB(db);
      return send(res, 200, { ok: true, data: db });
    }

    if (parts[0] === 'debts' && parts.length === 4 && parts[2] === 'entry' && req.method === 'DELETE') {
      const db = readDB();
      const debt = db.debts.find(d => d.id === parts[1]);
      if (!debt) return send(res, 404, { error: 'Dívida não encontrada' });
      debt.entries = debt.entries.filter(e => e.id !== parts[3]);
      writeDB(db);
      return send(res, 200, { ok: true, data: db });
    }

    if (parts[0] === 'settings' && req.method === 'PATCH') {
      const db = readDB();
      db.settings = { ...db.settings, ...(await readBody(req)) };
      writeDB(db);
      return send(res, 200, { ok: true, settings: db.settings, data: db });
    }

    if (parts[0] === 'reset' && req.method === 'POST') {
      writeDB(DEFAULT_DATA);
      return send(res, 200, { ok: true, data: DEFAULT_DATA });
    }

    send(res, 404, { error: 'Rota não encontrada' });
  } catch (e) {
    send(res, 500, { error: e.message || 'Erro interno' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname.slice(5));
  }

  serveStatic({ pathname: pathname }, res);
});

server.listen(PORT, () => {
  ensureDataDir();
  readDB();
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
