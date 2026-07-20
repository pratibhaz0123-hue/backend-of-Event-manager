# Ledger Board

A shared coordination board for any event or project — Teachers' Day, a
potluck, a launch checklist, a small team's task list. Works for two kinds
of items at once: tasks to do, and things people are bringing. Everyone on
the team opens the same board with a 6-character code and sees each other's
updates.

## What it does

- **Create a board** — name it, optionally give it a date and a note.
- **Get a join code** — a 6-character code (like `8F3K2Q`) that anyone can
  use to open the same board from their own phone or laptop.
- **Add people** — no accounts or passwords, just names.
- **Add items** — a task or a thing to bring, grouped by category
  (Refreshments, Setup, Decorations, or whatever fits).
- **Claim and complete** — tap an item to claim it, mark it done when it's
  handled. Everyone else's screen picks up the change automatically
  (the board polls the server every few seconds).
- **Track progress** — a progress bar shows how much of the board is done.

There's no login system by design — anyone with the code can view and edit
the board, the same way anyone with a shared sign-up sheet could write on
it. That keeps it fast to set up for a one-off event. If you need real
access control later, that's the natural next thing to add (see below).

## Requirements

- [Node.js](https://nodejs.org) version 18 or newer.

## Setup

```bash
cd ledger-app
npm install
npm start
```

Then open **http://localhost:3000** in your browser.

The first run creates a `data/ledger.db` SQLite file next to the app —
that's the entire database, no separate database server to install or
configure. Everything is stored there and survives restarts.

## Using it with a team

`npm start` runs the server on your own machine, reachable only from that
machine at `localhost:3000`. To actually share a board with other people,
the server needs to run somewhere everyone can reach it — one of:

- **A free hosting service** (e.g. Render, Railway, Fly.io) — push this
  folder to a Git repo and connect it; most of these detect `npm start`
  automatically. This is the easiest way to get a real shareable link.
- **Your own network** — run `npm start` on a machine that stays on, and
  have teammates on the same Wi-Fi visit `http://<that-machine's-IP>:3000`.
- **A VPS** — run it with a process manager like `pm2` so it survives
  reboots, behind a domain name if you want a clean URL.

Wherever it runs, the board code is what people share — not a login.

## Project structure

```
ledger-app/
  server.js          Express server + REST API
  db.js               SQLite schema and connection (better-sqlite3)
  package.json
  public/
    index.html         App shell (landing screen + board screen)
    style.css           All styling
    app.js               Frontend logic (fetch calls + rendering + polling)
  data/                 Created on first run — the SQLite database lives here
```

## API reference

All endpoints are under `/api`. A board is identified by its `code`.

| Method | Path                                   | Purpose                          |
|--------|-----------------------------------------|-----------------------------------|
| POST   | `/api/boards`                           | Create a board                    |
| GET    | `/api/boards/:code`                     | Get a board with members + items  |
| POST   | `/api/boards/:code/members`             | Add a person                      |
| DELETE | `/api/boards/:code/members/:memberId`   | Remove a person                   |
| POST   | `/api/boards/:code/items`               | Add an item                       |
| PATCH  | `/api/boards/:code/items/:itemId`       | Update status, assignee, or text  |
| DELETE | `/api/boards/:code/items/:itemId`       | Remove an item                    |

Every mutating call returns the full, current board — the frontend just
replaces its state with whatever comes back, so it can't drift out of sync.

## Ideas for extending it

- Real-time updates via WebSockets instead of polling (swap the `setInterval`
  in `app.js` for a socket connection; the REST API can stay as-is).
- Per-board passwords or a host/admin role.
- Due dates and reminders per item.
- Export a board's checklist as a PDF or printable sheet.
