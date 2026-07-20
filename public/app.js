// app.js — Ledger Board frontend.
// Plain JS, no build step. Polls the server every few seconds so everyone
// on the board sees each other's changes without a manual refresh.

(() => {
  const POLL_MS = 4000;
  const LAST_BOARD_KEY = 'ledgerboard:lastCode';
  const CURRENT_PERSON_KEY_PREFIX = 'ledgerboard:person:'; // + code

  const state = {
    board: null,
    pollTimer: null,
    currentPersonId: null, // "this is me" on this device, for the claim shortcut
    pendingClaimItemId: null,
  };

  // ---------- tiny DOM helpers ----------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const el = (tag, opts = {}, children = []) => {
    const node = document.createElement(tag);
    Object.entries(opts).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    });
    children.forEach((c) => c && node.appendChild(c));
    return node;
  };

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('is-visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.remove('is-visible'), 2600);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  // ---------- view switching ----------
  function showView(name) {
    $('#view-landing').hidden = name !== 'landing';
    $('#view-board').hidden = name !== 'board';
  }

  function closeModal() {
    $('#modal-backdrop').hidden = true;
    $$('.modal').forEach((m) => (m.hidden = true));
    state.pendingClaimItemId = null;
  }

  function openModal(id) {
    $('#modal-backdrop').hidden = false;
    $$('.modal').forEach((m) => (m.hidden = m.id !== id));
  }

  // ---------- board loading ----------
  async function loadBoard(code, { silent } = {}) {
    try {
      const board = await api(`/api/boards/${encodeURIComponent(code)}`);
      state.board = board;
      renderBoard();
      return board;
    } catch (err) {
      if (!silent) throw err;
      // A silent poll failure (e.g. board deleted elsewhere) — stop polling quietly.
      stopPolling();
    }
  }

  function startPolling(code) {
    stopPolling();
    state.pollTimer = setInterval(() => loadBoard(code, { silent: true }), POLL_MS);
  }
  function stopPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = null;
  }

  function enterBoard(code) {
    localStorage.setItem(LAST_BOARD_KEY, code);
    state.currentPersonId = localStorage.getItem(CURRENT_PERSON_KEY_PREFIX + code) || null;
    showView('board');
    loadBoard(code)
      .then(() => startPolling(code))
      .catch((err) => {
        toast(err.message);
        showView('landing');
      });
  }

  function leaveBoard() {
    stopPolling();
    localStorage.removeItem(LAST_BOARD_KEY);
    state.board = null;
    showView('landing');
  }

  // ---------- rendering ----------
  function renderBoard() {
    const b = state.board;
    if (!b) return;

    $('#board-name').textContent = b.name;
    $('#board-code').textContent = b.code;

    const metaBits = [];
    if (b.eventDate) {
      const d = new Date(b.eventDate + 'T00:00:00');
      if (!isNaN(d)) metaBits.push(d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }));
    }
    metaBits.push(`${b.items.length} item${b.items.length === 1 ? '' : 's'}`);
    metaBits.push(`${b.members.length} ${b.members.length === 1 ? 'person' : 'people'}`);
    $('#board-meta').textContent = metaBits.join(' · ');

    const descEl = $('#board-desc');
    if (b.description) {
      descEl.textContent = b.description;
      descEl.hidden = false;
    } else {
      descEl.hidden = true;
    }

    const done = b.items.filter((i) => i.status === 'done').length;
    const total = b.items.length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    $('#progress-fill').style.width = pct + '%';
    $('#progress-track').setAttribute('aria-valuenow', String(pct));
    $('#progress-label').textContent = `${done} of ${total} done`;

    // people strip
    const strip = $('#people-strip');
    strip.innerHTML = '';
    b.members.forEach((m) => strip.appendChild(el('span', { class: 'people-chip', text: m.name })));

    // category datalist for the add-item form
    const categories = Array.from(new Set(b.items.map((i) => i.category).filter(Boolean)));
    const datalist = $('#category-suggestions');
    datalist.innerHTML = '';
    categories.forEach((c) => datalist.appendChild(el('option', { value: c })));

    renderItems();
  }

  function memberName(id) {
    const m = state.board.members.find((x) => x.id === id);
    return m ? m.name : null;
  }

  function renderItems() {
    const wrap = $('#items-wrap');
    wrap.innerHTML = '';
    const items = state.board.items;

    $('#empty-state').hidden = items.length !== 0;
    if (items.length === 0) return;

    // Group by category, preserving first-seen order.
    const groups = new Map();
    items.forEach((item) => {
      const cat = item.category || 'General';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(item);
    });

    for (const [category, groupItems] of groups) {
      const groupEl = el('div', { class: 'category-group' });
      groupEl.appendChild(el('div', { class: 'category-heading', text: category }));
      groupItems.forEach((item) => groupEl.appendChild(renderItemRow(item)));
      wrap.appendChild(groupEl);
    }
  }

  function renderItemRow(item) {
    const row = el('div', { class: 'item-row' });

    // main
    const main = el('div', { class: 'item-main' });
    main.appendChild(el('div', { class: 'item-title' + (item.status === 'done' ? ' is-done' : ''), text: item.title }));
    if (item.notes) main.appendChild(el('div', { class: 'item-notes', text: item.notes }));
    row.appendChild(main);

    // assignee
    const name = item.assigned_to ? memberName(item.assigned_to) : null;
    const assigneeEl = el('button', {
      class: 'item-assignee' + (!name ? ' is-unclaimed' : ''),
      text: name || 'Unclaimed — tap to claim',
      onclick: () => openClaimModal(item.id),
    });
    assigneeEl.style.background = 'none';
    assigneeEl.style.border = 'none';
    assigneeEl.style.cursor = 'pointer';
    assigneeEl.style.padding = '0';
    assigneeEl.style.textAlign = 'left';
    row.appendChild(assigneeEl);

    // status flag / stamp
    if (item.status === 'done') {
      const stampWrap = el('span', { class: 'stamp-wrap' });
      stampWrap.appendChild(el('span', { class: 'stamp', text: 'DONE' }));
      row.appendChild(stampWrap);
    } else {
      row.appendChild(
        el('span', {
          class: `status-flag ${item.status}`,
          text: item.status === 'claimed' ? 'Claimed' : 'Unclaimed',
        })
      );
    }

    // actions
    const actions = el('div', { class: 'item-actions' });

    if (item.status !== 'done') {
      actions.appendChild(
        el(
          'button',
          {
            class: 'icon-btn',
            title: 'Mark done',
            'aria-label': 'Mark done',
            onclick: () => updateItem(item.id, { status: 'done' }),
          },
          [document.createTextNode('✓')]
        )
      );
    } else {
      actions.appendChild(
        el(
          'button',
          {
            class: 'icon-btn',
            title: 'Reopen',
            'aria-label': 'Reopen item',
            onclick: () => updateItem(item.id, { status: item.assigned_to ? 'claimed' : 'unclaimed' }),
          },
          [document.createTextNode('↺')]
        )
      );
    }

    actions.appendChild(
      el(
        'button',
        {
          class: 'icon-btn',
          title: 'Edit',
          'aria-label': 'Edit item',
          onclick: () => openEditItem(item),
        },
        [document.createTextNode('✎')]
      )
    );

    actions.appendChild(
      el(
        'button',
        {
          class: 'icon-btn danger',
          title: 'Delete',
          'aria-label': 'Delete item',
          onclick: () => deleteItem(item.id, item.title),
        },
        [document.createTextNode('×')]
      )
    );

    row.appendChild(actions);
    return row;
  }

  // ---------- mutations ----------
  async function updateItem(itemId, patch) {
    try {
      const board = await api(`/api/boards/${state.board.code}/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      state.board = board;
      renderBoard();
    } catch (err) {
      toast(err.message);
    }
  }

  async function deleteItem(itemId, title) {
    if (!confirm(`Remove "${title}" from the board?`)) return;
    try {
      const board = await api(`/api/boards/${state.board.code}/items/${itemId}`, { method: 'DELETE' });
      state.board = board;
      renderBoard();
    } catch (err) {
      toast(err.message);
    }
  }

  function openClaimModal(itemId) {
    const item = state.board.items.find((i) => i.id === itemId);
    if (!item) return;
    state.pendingClaimItemId = itemId;

    $('#claim-item-title').textContent = item.title;
    const list = $('#claim-people-list');
    list.innerHTML = '';

    if (state.board.members.length === 0) {
      $('#claim-empty').hidden = false;
    } else {
      $('#claim-empty').hidden = true;
      state.board.members.forEach((m) => {
        const isCurrent = item.assigned_to === m.id;
        list.appendChild(
          el(
            'button',
            {
              class: 'claim-person-btn' + (isCurrent ? ' is-current' : ''),
              type: 'button',
              onclick: async () => {
                localStorage.setItem(CURRENT_PERSON_KEY_PREFIX + state.board.code, m.id);
                await updateItem(itemId, { assignedTo: m.id });
                closeModal();
              },
            },
            [document.createTextNode(isCurrent ? `${m.name} (claimed — tap again to unclaim)` : m.name)]
          )
        );
      });
      if (item.assigned_to) {
        list.appendChild(
          el(
            'button',
            {
              class: 'claim-person-btn',
              type: 'button',
              onclick: async () => {
                await updateItem(itemId, { assignedTo: null });
                closeModal();
              },
            },
            [document.createTextNode('Unclaim this item')]
          )
        );
      }
    }

    openModal('modal-claim');
  }

  function openEditItem(item) {
    $('#modal-item-title').textContent = 'Edit item';
    $('#item-submit').textContent = 'Save changes';
    $('#item-id').value = item.id;
    $('#item-title').value = item.title;
    $('#item-category').value = item.category || '';
    $('#item-notes').value = item.notes || '';
    openModal('modal-item');
  }

  function openAddItem() {
    $('#modal-item-title').textContent = 'Add item';
    $('#item-submit').textContent = 'Add item';
    $('#form-item').reset();
    $('#item-id').value = '';
    openModal('modal-item');
  }

  // ---------- event wiring ----------
  function wireLanding() {
    $('#form-create').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#create-name').value.trim();
      const eventDate = $('#create-date').value;
      const description = $('#create-desc').value.trim();
      if (!name) return;

      const submitBtn = e.target.querySelector('button[type=submit]');
      submitBtn.disabled = true;
      try {
        const board = await api('/api/boards', {
          method: 'POST',
          body: JSON.stringify({ name, eventDate, description }),
        });
        state.board = board;
        e.target.reset();
        toast(`Board created — code ${board.code}`);
        localStorage.setItem(LAST_BOARD_KEY, board.code);
        showView('board');
        renderBoard();
        startPolling(board.code);
      } catch (err) {
        toast(err.message);
      } finally {
        submitBtn.disabled = false;
      }
    });

    $('#form-join').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('#join-code').value.trim().toUpperCase();
      if (!code) return;
      $('#join-error').hidden = true;
      enterBoard(code);
    });
  }

  function wireBoard() {
    $('#btn-leave').addEventListener('click', leaveBoard);

    $('#btn-copy-code').addEventListener('click', async () => {
      const code = state.board.code;
      try {
        await navigator.clipboard.writeText(code);
        toast('Code copied — share it with your team');
      } catch {
        toast(`Board code: ${code}`);
      }
    });

    $('#btn-add-item').addEventListener('click', openAddItem);
    $('#btn-add-member').addEventListener('click', () => {
      $('#form-member').reset();
      openModal('modal-member');
    });

    $('#form-item').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#item-id').value;
      const title = $('#item-title').value.trim();
      const category = $('#item-category').value.trim() || 'General';
      const notes = $('#item-notes').value.trim();
      if (!title) return;

      try {
        let board;
        if (id) {
          board = await api(`/api/boards/${state.board.code}/items/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ title, category, notes }),
          });
        } else {
          board = await api(`/api/boards/${state.board.code}/items`, {
            method: 'POST',
            body: JSON.stringify({ title, category, notes }),
          });
        }
        state.board = board;
        renderBoard();
        closeModal();
      } catch (err) {
        toast(err.message);
      }
    });

    $('#form-member').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#member-name').value.trim();
      if (!name) return;
      try {
        const board = await api(`/api/boards/${state.board.code}/members`, {
          method: 'POST',
          body: JSON.stringify({ name }),
        });
        state.board = board;
        renderBoard();
        closeModal();
      } catch (err) {
        toast(err.message);
      }
    });

    $$('[data-close-modal]').forEach((btn) => btn.addEventListener('click', closeModal));
    $('#modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  // ---------- boot ----------
  function boot() {
    wireLanding();
    wireBoard();

    const lastCode = localStorage.getItem(LAST_BOARD_KEY);
    if (lastCode) {
      enterBoard(lastCode);
    } else {
      showView('landing');
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
