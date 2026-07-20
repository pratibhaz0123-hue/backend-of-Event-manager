// server.js — Ledger Board: a shared coordination board for any event or
// project ("Teachers Day", a potluck, a small team's task list, etc).
// Works for any kind of item: a task to do, or a thing someone is bringing.
//
// Run with: node server.js   (or: npm start)
// Then open: http://localhost:3000

const express = require('express');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------

function newId() {
  return crypto.randomBytes(12).toString('hex');
}

function newCode() {
  // 6-character human-friendly join code, avoids ambiguous chars (0/O, 1/I).
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[crypto.randomInt(alphabet.length)];
  }
  return code;
}

function now() {
  return new Date().toISOString();
}

function getBoardByCode(code) {
  return db
    .prepare('SELECT * FROM boards WHERE code = ?')
    .get(String(code || '').toUpperCase());
}

function serializeBoard(board) {
  const members = db
    .prepare('SELECT id, name, created_at FROM members WHERE board_id = ? ORDER BY created_at ASC')
    .all(board.id);

  const items = db
    .prepare('SELECT * FROM items WHERE board_id = ? ORDER BY created_at ASC')
    .all(board.id);

  return {
    id: board.id,
    code: board.code,
    name: board.name,
    description: board.description,
    eventDate: board.event_date,
    createdAt: board.created_at,
    members,
    items,
  };
}

function requireBoard(req, res, next) {
  const board = getBoardByCode(req.params.code);
  if (!board) {
    return res.status(404).json({ error: 'No board found with that code.' });
  }
  req.board = board;
  next();
}

// ---------- API: boards ----------

// Create a new board.
app.post('/api/boards', (req, res) => {
  const { name, description, eventDate } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'A board name is required.' });
  }

  const id = newId();
  let code = newCode();
  // Guard against the rare code collision.
  while (getBoardByCode(code)) code = newCode();

  db.prepare(
    `INSERT INTO boards (id, code, name, description, event_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, code, String(name).trim(), description || '', eventDate || '', now());

  const board = getBoardByCode(code);
  res.status(201).json(serializeBoard(board));
});

// Fetch a board (and everything on it) by its join code.
app.get('/api/boards/:code', requireBoard, (req, res) => {
  res.json(serializeBoard(req.board));
});

// ---------- API: members ----------

app.post('/api/boards/:code/members', requireBoard, (req, res) => {
  const { name } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'A name is required.' });
  }
  const id = newId();
  db.prepare(
    `INSERT INTO members (id, board_id, name, created_at) VALUES (?, ?, ?, ?)`
  ).run(id, req.board.id, String(name).trim(), now());

  res.status(201).json(serializeBoard(req.board));
});

app.delete('/api/boards/:code/members/:memberId', requireBoard, (req, res) => {
  db.prepare('DELETE FROM members WHERE id = ? AND board_id = ?').run(
    req.params.memberId,
    req.board.id
  );
  res.json(serializeBoard(req.board));
});

// ---------- API: items ----------

const VALID_STATUSES = new Set(['unclaimed', 'claimed', 'done']);

app.post('/api/boards/:code/items', requireBoard, (req, res) => {
  const { title, category, notes } = req.body || {};
  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: 'An item title is required.' });
  }
  const id = newId();
  const ts = now();
  db.prepare(
    `INSERT INTO items (id, board_id, title, category, notes, assigned_to, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, 'unclaimed', ?, ?)`
  ).run(id, req.board.id, String(title).trim(), (category || 'General').trim(), notes || '', ts, ts);

  res.status(201).json(serializeBoard(req.board));
});

app.patch('/api/boards/:code/items/:itemId', requireBoard, (req, res) => {
  const item = db
    .prepare('SELECT * FROM items WHERE id = ? AND board_id = ?')
    .get(req.params.itemId, req.board.id);
  if (!item) return res.status(404).json({ error: 'Item not found.' });

  const { status, assignedTo, title, category, notes } = req.body || {};

  if (status !== undefined) {
    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    db.prepare('UPDATE items SET status = ?, updated_at = ? WHERE id = ?').run(
      status,
      now(),
      item.id
    );
  }

  if (assignedTo !== undefined) {
    // assignedTo may be a member id, or null to unclaim.
    if (assignedTo === null) {
      db.prepare(
        `UPDATE items SET assigned_to = NULL, status = 'unclaimed', updated_at = ? WHERE id = ?`
      ).run(now(), item.id);
    } else {
      const member = db
        .prepare('SELECT id FROM members WHERE id = ? AND board_id = ?')
        .get(assignedTo, req.board.id);
      if (!member) return res.status(400).json({ error: 'Unknown member.' });
      const nextStatus = item.status === 'done' ? 'done' : 'claimed';
      db.prepare(
        'UPDATE items SET assigned_to = ?, status = ?, updated_at = ? WHERE id = ?'
      ).run(assignedTo, nextStatus, now(), item.id);
    }
  }

  if (title !== undefined) {
    if (!String(title).trim()) return res.status(400).json({ error: 'Title cannot be empty.' });
    db.prepare('UPDATE items SET title = ?, updated_at = ? WHERE id = ?').run(
      String(title).trim(),
      now(),
      item.id
    );
  }

  if (category !== undefined) {
    db.prepare('UPDATE items SET category = ?, updated_at = ? WHERE id = ?').run(
      String(category).trim() || 'General',
      now(),
      item.id
    );
  }

  if (notes !== undefined) {
    db.prepare('UPDATE items SET notes = ?, updated_at = ? WHERE id = ?').run(
      notes,
      now(),
      item.id
    );
  }

  res.json(serializeBoard(req.board));
});

app.delete('/api/boards/:code/items/:itemId', requireBoard, (req, res) => {
  db.prepare('DELETE FROM items WHERE id = ? AND board_id = ?').run(
    req.params.itemId,
    req.board.id
  );
  res.json(serializeBoard(req.board));
});

// Fallback: send the app shell for any non-API route (simple SPA-style routing).
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Ledger Board running at http://localhost:${PORT}`);
});
