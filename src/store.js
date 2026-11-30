function sanitizeView(view) {
  const next = {
    status: STATUS.ACTIVE,
    label: null,
    search: "",
    field: SORT_FIELD.MODIFIED,
    dir: SORT_DIR.DESC,
  };
  if (!view || typeof view !== "object") return next;
  if (view.status === STATUS.ACTIVE || view.status === STATUS.ARCHIVED || view.status === STATUS.DELETED) {
    next.status = view.status;
  }
  if (Number.isSafeInteger(view.label) && view.label > 0) next.label = view.label;
  if (typeof view.search === "string") next.search = view.search.slice(0, 2000);
  if (view.field === SORT_FIELD.ADDED || view.field === SORT_FIELD.MODIFIED
      || view.field === SORT_FIELD.TITLE || view.field === SORT_FIELD.CUSTOM) {
    next.field = view.field;
  }
  if (view.dir === SORT_DIR.ASC || view.dir === SORT_DIR.DESC) next.dir = view.dir;
  return next;
}

/* ------------------------------------------------------------------ store */
const store = {
  notes: new Map(),
  labels: new Map(),
  nextId: 1,
  view: { status: STATUS.ACTIVE, label: null, search: "", field: SORT_FIELD.MODIFIED, dir: SORT_DIR.DESC },
  _listeners: [],

  onChange(fn) { this._listeners.push(fn); },
  emit() { for (const fn of this._listeners) fn(); },

  async load() {
    await db.migrateLegacy();
    const notes = await db.getAll("notes");
    const labels = await db.getAll("labels");
    const meta = await db.getMeta("nextId");
    // Re-check shape and drawings: IndexedDB is writable from the same origin,
    // and older rows may predate current validators.
    this.notes = new Map();
    const dropNoteIds = [];
    const needsOrder = [];
    let minOrder = null;
    for (const raw of notes) {
      if (!raw || typeof raw !== "object") continue;
      const n = { ...raw };
      if (!Number.isSafeInteger(n.id) || n.id <= 0) {
        if (n.id !== undefined && n.id !== null) dropNoteIds.push(n.id);
        continue;
      }
      const hasOrder = validOrder(n.order) !== null;
      const hadLegacyRank = "rank" in n;
      if (!Array.isArray(n.labels)) n.labels = [];
      normalizeNote(n);
      if (n.type === TYPE.DRAW && n.metadata && n.metadata.kind === "draw") {
        n.metadata = { kind: "draw", data: validDrawing(n.metadata.data) };
      }
      n.reminder = n.reminder ? normalizeReminder(n.reminder) : null;
      if (hasOrder) {
        if (minOrder === null || n.order < minOrder) minOrder = n.order;
      } else {
        needsOrder.push(n);
      }
      if (hadLegacyRank && hasOrder) db.put("notes", n).catch(() => {});
      this.notes.set(n.id, n);
    }
    if (needsOrder.length) {
      needsOrder.sort((a, b) => (b.modified || 0) - (a.modified || 0) || b.id - a.id);
      let cursor = minOrder === null ? 0 : minOrder - ORDER_STEP * needsOrder.length;
      for (const n of needsOrder) {
        n.order = cursor;
        cursor += ORDER_STEP;
        db.put("notes", n).catch(() => {});
      }
    }
    this.labels = new Map();
    const dropLabelIds = [];
    for (const raw of labels) {
      if (!raw || typeof raw !== "object") continue;
      if (!Number.isSafeInteger(raw.id) || raw.id <= 0 || typeof raw.name !== "string" || !raw.name.trim()) {
        if (raw.id !== undefined && raw.id !== null) dropLabelIds.push(raw.id);
        continue;
      }
      this.labels.set(raw.id, { id: raw.id, name: raw.name, hidden: raw.hidden === true });
    }
    for (const id of dropNoteIds) db.del("notes", id).catch(() => {});
    for (const id of dropLabelIds) db.del("labels", id).catch(() => {});
    this.nextId = Number.isSafeInteger(meta) && meta > 0 ? meta : this._inferNextId();
    const view = await db.getMeta("view");
    const clean = sanitizeView(view);
    this.view.status = clean.status;
    this.view.label = clean.label;
    this.view.search = clean.search;
    this.view.field = clean.field;
    this.view.dir = clean.dir;
    const viewKeys = view && typeof view === "object" ? Object.keys(view) : [];
    const viewOk = viewKeys.length === 5 && viewKeys.every((k) => view[k] === clean[k]);
    if (!viewOk) this.persistView();
  },
  _inferNextId() {
    let max = 0;
    for (const id of this.notes.keys()) if (typeof id === "number" && id > max) max = id;
    for (const id of this.labels.keys()) if (typeof id === "number" && id > max) max = id;
    return max + 1;
  },
  persistView() { db.setMetaSafe("view", this.view); },

  labelColor(id) {
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return `hsl(${Math.abs(h) % 360} 55% 45%)`;
  },

  lowestOrder() {
    let lowest = null;
    for (const n of this.notes.values()) {
      if (n.status === STATUS.DELETED) continue;
      const o = orderOf(n);
      if (lowest === null || o < lowest) lowest = o;
    }
    return lowest;
  },

  nextTopOrder() {
    return orderBetween(null, this.lowestOrder());
  },

  /* Reassigns evenly spaced order values when repeated drags narrow a gap. */
  async renumberOrder(sequence) {
    const updated = sequence.map((n, i) => ({ ...n, order: i * ORDER_STEP }));
    await db.tx(["notes"], "readwrite", (ns) => {
      for (const n of updated) ns.put(n);
    });
    for (const n of updated) this.notes.set(n.id, n);
    this.emit();
  },

  /* Returns the note that was written, allocating an id and order if new. */
  async put(note) {
    const needsOrder = validOrder(note.order) === null;
    if (note.id === undefined || note.id === null || note.id === 0) {
      note.id = this.nextId++;
      note.order = this.nextTopOrder();
    } else if (needsOrder) {
      note.order = this.nextTopOrder();
    }
    normalizeNote(note);
    this.notes.set(note.id, note);
    await db.put("notes", note);
    db.setMetaSafe("nextId", this.nextId);
    this.emit();
    return note;
  },
  async remove(id) {
    this.notes.delete(id);
    await db.del("notes", id);
    this.emit();
  },

  async putLabel(label) {
    if (label.id === undefined || label.id === null || label.id === 0) {
      label.id = this.nextId++;
    }
    this.labels.set(label.id, label);
    await db.put("labels", label);
    db.setMetaSafe("nextId", this.nextId);
    this.emit();
    return label;
  },

  /* Drops the label and strips it from every note that still references it. */
  async removeLabel(id) {
    this.labels.delete(id);
    await db.del("labels", id);
    for (const note of [...this.notes.values()]) {
      const labels = Array.isArray(note.labels) ? note.labels : [];
      if (!labels.includes(id)) continue;
      const fresh = { ...note, labels: labels.filter((l) => l !== id) };
      this.notes.set(note.id, fresh);
      await db.put("notes", fresh);
    }
    if (this.view.label === id) {
      this.view.label = null;
      this.persistView();
    }
    this.emit();
  },

  async newNote(patch, noteType = TYPE.TEXT) {
    const now = Date.now();
    return this.put({
      id: 0, type: noteType, title: "", content: "", metadata: blankMetadata(),
      added: now, modified: now, order: null, status: STATUS.ACTIVE,
      pinned: PINNED.UNPINNED, labels: [], ...patch,
    });
  },

  withReminder() {
    const out = [];
    for (const n of this.notes.values()) {
      if (n.reminder && n.status !== STATUS.DELETED) out.push(n);
    }
    return out;
  },

  /* Advances elapsed recurring reminders to their next future occurrence.
     A one-off or exhausted series stays on its last timestamp as overdue. */
  async catchUpReminders() {
    const now = Date.now();
    for (const note of this.withReminder()) {
      let r = note.reminder;
      const original = r;
      let guard = 0;
      while (r.next <= now) {
        const next = findNextReminder(r);
        if (next === r) break;
        r = next;
        if (++guard > 500) break;
      }
      if (r !== original) {
        const fresh = { ...note, reminder: r };
        this.notes.set(note.id, fresh);
        await db.put("notes", fresh);
      }
    }
  },

  async setReminder(noteId, reminder) {
    const note = this.notes.get(noteId);
    if (!note) return null;
    const clean = note.status === STATUS.DELETED ? null : reminder;
    const fresh = { ...note, reminder: clean, modified: Date.now() };
    this.notes.set(noteId, fresh);
    await db.put("notes", fresh);
    if (typeof syncEditorReminder === "function") syncEditorReminder(noteId, clean);
    this.emit();
    return fresh;
  },

  pruneView() {
    if (this.view.label !== null && !this.labels.has(this.view.label)) {
      this.view.label = null;
      this.persistView();
    }
  },

  visible() {
    const rawSearch = this.view.search;
    const q = (typeof rawSearch === "string" ? rawSearch : "").trim().toLowerCase();
    let out = [];
    for (const note of this.notes.values()) {
      if (note.status !== this.view.status) continue;
      if (this.view.label !== null && !(note.labels || []).includes(this.view.label)) continue;
      if (q) {
        const hay = (note.title + "\n" + notePreview(note)).toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(note);
    }
    const dir = this.view.dir === SORT_DIR.ASC ? 1 : -1;
    const field = this.view.field;
    out.sort((a, b) => {
      const pin = (b.pinned === PINNED.PINNED ? 1 : 0) - (a.pinned === PINNED.PINNED ? 1 : 0);
      if (pin !== 0) return pin;
      let r = 0;
      if (field === SORT_FIELD.TITLE) {
        r = (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" });
        if (r === 0) r = a.id - b.id;
      } else if (field === SORT_FIELD.ADDED) r = a.added - b.added;
      else if (field === SORT_FIELD.MODIFIED) r = a.modified - b.modified;
      else r = orderOf(a) - orderOf(b);
      return r === 0 ? a.id - b.id : r * dir;
    });
    return out;
  },

  counts() {
    const c = [0, 0, 0];
    for (const n of this.notes.values()) {
      if (n.status >= 0 && n.status < c.length) c[n.status]++;
    }
    return c;
  },
};

/* ------------------------------------------------------------- notifications
   Browsers do not wake closed web apps on exact timers, so reminders fire
   while the app is open and catch up elapsed reminders on next launch. */
const reminders = {
  supported: typeof Notification !== "undefined",
  permission: typeof Notification !== "undefined" ? Notification.permission : "unsupported",
  _timers: new Map(),
  _refreshTimer: null,
  _fired: new Set(),

  async requestPermission() {
    if (!this.supported) {
      toast(tr("action_reminders_unsupported"));
      return "unsupported";
    }
    if (Notification.permission === "granted") {
      this.permission = "granted";
      return "granted";
    }
    let result = Notification.permission;
    try {
      result = await Notification.requestPermission();
    } catch (e) {
      result = Notification.permission;
    }
    this.permission = result;
    return result;
  },

  MAX_DELAY: 6 * 60 * 60 * 1000,

  reschedule() {
    for (const id of this._timers.keys()) clearTimeout(this._timers.get(id));
    this._timers.clear();
    if (this._refreshTimer) {
      clearTimeout(this._refreshTimer);
      this._refreshTimer = null;
    }
    if (this.permission !== "granted") return;
    const now = Date.now();
    let hasFar = false;
    for (const note of store.withReminder()) {
      const r = note.reminder;
      if (r.done || r.next <= now) continue;
      const delay = r.next - now;
      if (delay > this.MAX_DELAY) {
        hasFar = true;
        continue;
      }
      const id = setTimeout(() => { this.fire(note.id).catch(() => {}); }, delay + 250);
      this._timers.set(note.id, id);
    }
    if (hasFar) {
      this._refreshTimer = setTimeout(() => {
        this._refreshTimer = null;
        this.catchUp().then(() => {
          if (typeof render === "function") render();
        }).catch(() => {});
      }, this.MAX_DELAY);
    }
  },

  async fire(noteId) {
    const note = store.notes.get(noteId);
    if (!note || !note.reminder) return;
    const r = note.reminder;
    const key = reminderKey(noteId, r.next);
    if (this._fired.has(key)) return;
    this._fired.add(key);
    if (this._fired.size > 200) this._fired = new Set([...this._fired].slice(-100));
    this.show(note);
    const next = findNextReminder(r);
    if (next !== r) await store.setReminder(noteId, next);
    this.reschedule();
  },

  /* The notification names no note, so the lock screen shows nothing private. */
  async show(note) {
    const title = tr("notify_reminder_title");
    const body = tr("notify_reminder_body");
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (reg) {
        await reg.showNotification(title, {
          body, tag: "note-" + note.id, renotify: true,
          icon: "icon-192.png", badge: "icon-192.png",
          data: { noteId: note.id },
        });
        return;
      }
    } catch (e) { /* fall through to page-level API */ }
    if (this.permission === "granted") {
      try {
        const n = new Notification(title, {
          body, tag: "note-" + note.id, icon: "icon-192.png",
          data: { noteId: note.id },
        });
        n.onclick = () => {
          try { window.focus(); } catch (e) { /* ignore */ }
          if (typeof openEditor === "function" && store.notes.has(note.id)) {
            openEditor(note.id);
          }
        };
      } catch (e) { /* platform refused */ }
    }
  },

  async catchUp() {
    const now = Date.now();
    const overdue = [];
    for (const note of store.withReminder()) {
      const r = note.reminder;
      if (r.done || r.next > now) continue;
      overdue.push({ note, next: r.next });
    }
    for (const { note, next } of overdue) {
      const key = reminderKey(note.id, next);
      if (this._fired.has(key)) continue;
      this._fired.add(key);
      if (this._fired.size > 200) this._fired = new Set([...this._fired].slice(-100));
      await this.show(note);
    }
    await store.catchUpReminders();
    this.reschedule();
  },
};

/* --------------------------------------------------------- import hardening
   An import file is untrusted input. Everything read out of one is length-,
   type-, and range-checked before it reaches the store or IndexedDB. */
const IMPORT_MAX_FILE_BYTES = 32 * 1024 * 1024;
const IMPORT_MAX_NOTES = 20000;
const IMPORT_MAX_LABELS = 2000;
const IMPORT_MAX_FIELD_CHARS = 1 * 1000 * 1000;
const IMPORT_MAX_TITLE = 20000;
const IMPORT_MAX_CONTENT = 4 * 1000 * 1000;
const IMPORT_MAX_LABEL_NAME = 500;
const IMPORT_MAX_LABELS_PER_NOTE = 500;
const IMPORT_MAX_DRAWING_CHARS = 8 * 1024 * 1024;

function validDrawing(v) {
  if (typeof v !== "string" || v.length > IMPORT_MAX_DRAWING_CHARS) return "";
  return /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : "";
}

function clampText(v, max) {
  return typeof v === "string" ? (v.length > max ? v.slice(0, max) : v) : "";
}

function enumValue(v, table, fallback) {
  return typeof v === "number" && Object.values(table).includes(v) ? v : fallback;
}

/* ------------------------------------------------------- export / import */
function exportReminder(r) {
  const out = {
    start: fmtDate(r.start),
    next: fmtDate(r.next),
    count: r.count,
    done: !!r.done,
  };
  const rec = r.recurrence ? normalizeRecurrence(r.recurrence) : null;
  if (rec) out.recurrence = rec;
  return out;
}

function importReminder(raw) {
  if (!raw || typeof raw !== "object") return null;
  const start = parseDate(raw.start !== undefined ? raw.start : raw.next);
  const next = parseDate(raw.next !== undefined ? raw.next : raw.start);
  let recurrence = null;
  if (raw.recurrence !== undefined && raw.recurrence !== null && raw.recurrence !== "") {
    recurrence = normalizeRecurrence(raw.recurrence);
    if (!recurrence) throw new BadData("unsupported recurrence");
  }
  return {
    start,
    next,
    recurrence,
    count: Math.max(1, parseInt(raw.count, 10) || 1),
    done: raw.done === true,
  };
}

function exportNote(note) {
  let metadata;
  if (note.type === TYPE.LIST) {
    metadata = { kind: "list", checked: Array.isArray(note.metadata?.checked) ? note.metadata.checked.slice() : [] };
  } else if (note.type === TYPE.DRAW) {
    metadata = { kind: "draw", data: typeof note.metadata?.data === "string" ? note.metadata.data : "" };
  } else {
    metadata = { kind: "blank" };
  }
  const out = {
    id: note.id,
    type: note.type,
    title: note.title,
    content: note.content,
    metadata,
    added: fmtDate(note.added),
    modified: fmtDate(note.modified),
    order: orderOf(note),
    status: note.status,
    pinned: note.pinned,
    labels: (Array.isArray(note.labels) ? note.labels : []).slice(),
  };
  if (note.reminder) out.reminder = exportReminder(note.reminder);
  return out;
}

function parseMetadata(rawMeta) {
  let parsed = rawMeta;
  // Older v1 backups stored metadata as a JSON string.
  if (typeof rawMeta === "string") {
    try { parsed = JSON.parse(rawMeta); } catch (e) { parsed = null; }
  }
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.checked)) return listMetadata(parsed.checked.map(Boolean));
    if (parsed.kind === "draw") return { kind: "draw", data: validDrawing(parsed.data) };
  }
  return blankMetadata();
}

function importNote(raw) {
  if (!raw || typeof raw !== "object") throw new BadData("note is not an object");
  const type = raw.type === undefined ? TYPE.TEXT : raw.type;
  if (type !== TYPE.TEXT && type !== TYPE.LIST && type !== TYPE.DRAW) {
    throw new BadData("bad note type: " + raw.type);
  }
  const suppliedOrder = validOrder(raw.order);
  const note = {
    id: Number.isSafeInteger(raw.id) && raw.id > 0 ? raw.id : 0,
    type,
    title: clampText(raw.title, IMPORT_MAX_TITLE),
    content: clampText(raw.content, IMPORT_MAX_CONTENT),
    metadata: parseMetadata(raw.metadata),
    added: parseDate(raw.added),
    modified: parseDate(raw.modified !== undefined ? raw.modified : raw.added),
    order: suppliedOrder === null ? 0 : suppliedOrder,
    status: enumValue(raw.status, STATUS, STATUS.ACTIVE),
    pinned: enumValue(raw.pinned, PINNED, PINNED.UNPINNED),
    labels: Array.isArray(raw.labels)
      ? raw.labels.filter((x) => typeof x === "number" && Number.isFinite(x))
        .slice(0, IMPORT_MAX_LABELS_PER_NOTE)
      : [],
    reminder: importReminder(raw.reminder),
  };
  normalizeNote(note);
  note.order = suppliedOrder;
  return note;
}

function serialize() {
  const notes = [];
  for (const n of store.notes.values()) notes.push(exportNote(n));
  const labels = [];
  for (const l of store.labels.values()) {
    labels.push({ id: l.id, name: l.name, hidden: l.hidden === true });
  }
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    notes,
    labels,
  }, null, 1);
}

/* Extracts `{ notes, labels, futureVersion }` from either native v2 backups
   or older v1 backups so existing backup files continue to restore cleanly. */
function unpackBackup(parsed) {
  if (!parsed || typeof parsed !== "object") throw new BadData("File is not a notes backup.");

  // Native Seclusa Notes v2: { format: "seclusa-notes", version: 2, notes: [...], labels: [...] }
  if (Array.isArray(parsed.notes)) {
    const version = parsed.version;
    if (typeof version !== "number" || version < 1) {
      throw new BadData("Unsupported backup version: " + version);
    }
    const labels = parsed.labels === undefined ? [] : parsed.labels;
    if (!Array.isArray(labels)) throw new BadData("File is not a notes backup.");
    return {
      noteEntries: parsed.notes.map((n, i) => [Number.isSafeInteger(n?.id) && n.id > 0 ? n.id : i + 1, n]),
      labelEntries: labels.map((l, i) => [Number.isSafeInteger(l?.id) && l.id > 0 ? l.id : i + 1, l]),
      futureVersion: version > BACKUP_VERSION,
    };
  }

  // Older v1 wrapped backup: { format: "seclusa-notes" | "seclusa-nocal", notes: { version, notes: {}, labels: {} } }
  const doc = (parsed.format === BACKUP_FORMAT || parsed.format === "seclusa-nocal")
    && parsed.notes && typeof parsed.notes === "object" && parsed.notes.notes !== undefined
    ? parsed.notes
    : parsed;

  if (!doc || typeof doc !== "object" || !doc.notes || typeof doc.notes !== "object" || Array.isArray(doc.notes)) {
    throw new BadData("File is not a notes backup.");
  }
  if (typeof doc.version !== "number" || doc.version < 1) {
    throw new BadData("Unsupported backup version: " + doc.version);
  }
  if (doc.labels !== undefined && (typeof doc.labels !== "object" || doc.labels === null || Array.isArray(doc.labels))) {
    throw new BadData("File is not a notes backup.");
  }
  return {
    noteEntries: Object.entries(doc.notes).map(([k, v]) => [Number(k), v]),
    labelEntries: Object.entries(doc.labels || {}).map(([k, v]) => [Number(k), v]),
    futureVersion: doc.version > 5,
  };
}

async function importData(text) {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (e) { throw new BadData("File is not valid JSON."); }

  const { noteEntries, labelEntries, futureVersion } = unpackBackup(parsed);
  if (noteEntries.length > IMPORT_MAX_NOTES) {
    throw new BadData("File holds too many notes (max " + IMPORT_MAX_NOTES + ").");
  }
  if (labelEntries.length > IMPORT_MAX_LABELS) {
    throw new BadData("File holds too many labels (max " + IMPORT_MAX_LABELS + ").");
  }
  for (const [, raw] of noteEntries) {
    const note = raw && typeof raw === "object" ? raw : {};
    if (typeof note.title === "string" && note.title.length > IMPORT_MAX_FIELD_CHARS) {
      throw new BadData("A note title is too long to import.");
    }
    if (typeof note.content === "string" && note.content.length > IMPORT_MAX_FIELD_CHARS) {
      throw new BadData("A note is too long to import (max " + IMPORT_MAX_FIELD_CHARS + " characters).");
    }
  }

  // Build the merge in memory and commit in one transaction; roll back on abort.
  const snapNotes = new Map(store.notes);
  const snapLabels = new Map(store.labels);
  const snapNextId = store.nextId;
  const labelPuts = [];
  const notePuts = [];

  try {
    const byName = new Map();
    for (const l of store.labels.values()) byName.set(l.name, l);
    const labelMap = new Map();
    const addedLabels = [];

    for (const [srcId, raw] of labelEntries) {
      if (!raw || typeof raw !== "object") continue;
      if (!Number.isSafeInteger(srcId) || srcId < 0) continue;
      const name = clampText(raw.name, IMPORT_MAX_LABEL_NAME).trim().replace(/\s+/g, " ");
      if (!name) continue;
      const matchByName = byName.get(name);
      if (matchByName) {
        labelMap.set(srcId, matchByName.id);
        continue;
      }
      const chosenId = srcId > 0 && !store.labels.has(srcId) && !addedLabels.some((l) => l.id === srcId)
        ? srcId
        : store.nextId++;
      if (chosenId >= store.nextId) store.nextId = chosenId + 1;
      const created = { id: chosenId, name, hidden: raw.hidden === true };
      addedLabels.push(created);
      store.labels.set(created.id, created);
      byName.set(created.name, created);
      labelMap.set(srcId, created.id);
      labelPuts.push(created);
    }

    const usedOrders = new Set();
    let lowest = null;
    for (const n of store.notes.values()) {
      const o = orderOf(n);
      usedOrders.add(o);
      if (lowest === null || o < lowest) lowest = o;
    }

    let inserted = 0, merged = 0, renamed = 0, skipped = 0;
    for (const [srcId, raw] of noteEntries) {
      if (!Number.isSafeInteger(srcId) || srcId < 0) continue;
      let note;
      try { note = importNote(raw); }
      catch (e) { skipped++; continue; }

      note.labels = [...new Set(
        note.labels.map((id) => labelMap.get(id)).filter((id) => typeof id === "number")
      )];
      if (note.order === null || usedOrders.has(note.order)) {
        note.order = orderBetween(null, lowest);
        lowest = note.order;
      } else if (lowest === null || note.order < lowest) {
        lowest = note.order;
      }
      usedOrders.add(note.order);

      const id = srcId > 0 ? srcId : note.id;
      const existing = id > 0 ? store.notes.get(id) : null;
      if (!existing) {
        note.id = id > 0 ? id : store.nextId++;
        if (note.id >= store.nextId) store.nextId = note.id + 1;
        store.notes.set(note.id, note);
        notePuts.push(note);
        inserted++;
      } else if (existing.added === note.added && existing.modified === note.modified) {
        const combined = {
          ...note,
          id: existing.id,
          reminder: existing.reminder && note.reminder && existing.reminder.start !== note.reminder.start
            ? existing.reminder
            : note.reminder || existing.reminder,
          labels: [...new Set([...existing.labels, ...note.labels])],
        };
        store.notes.set(combined.id, combined);
        notePuts.push(combined);
        merged++;
      } else {
        note.id = store.nextId++;
        store.notes.set(note.id, note);
        notePuts.push(note);
        renamed++;
      }
    }

    await db.tx(["notes", "labels", "meta"], "readwrite", (ns, ls, ms) => {
      for (const l of labelPuts) ls.put(l);
      for (const n of notePuts) ns.put(n);
      ms.put(store.nextId, "nextId");
    });

    store.emit();
    return { inserted, merged, renamed, skipped, labels: addedLabels.length, futureVersion };
  } catch (e) {
    store.notes = snapNotes;
    store.labels = snapLabels;
    store.nextId = snapNextId;
    throw e;
  }
}

/* ------------------------------------------------------------------- toast */
let toastTimer = null;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("open");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("open"), 2600);
}
function confirmDialog(title, text, okLabel) {
  return new Promise((resolve) => {
    $("cf-title").textContent = title;
    $("cf-text").textContent = text;
    $("cf-ok").textContent = okLabel || "Continue";
    const dlg = $("dlg-confirm");
    const done = (v) => {
      dlg.removeEventListener("close", onClose);
      if (dlg.open) dlg.close();
      $("cf-ok").onclick = null;
      $("cf-cancel").onclick = null;
      resolve(v);
    };
    const onClose = () => done(false);
    dlg.addEventListener("close", onClose, { once: true });
    $("cf-ok").onclick = () => done(true);
    $("cf-cancel").onclick = () => done(false);
    dlg.showModal();
  });
}

/* ------------------------------------------------------------------ sheets */
let openSheet = null;
function showSheet(id) {
  closeSheet();
  openSheet = id;
  $("scrim").classList.add("open");
  $(id).classList.add("open");
  $(id).setAttribute("aria-hidden", "false");
  const menu = $("btn-menu");
  if (menu && id === "sheet-main") menu.setAttribute("aria-expanded", "true");
}
function closeSheet() {
  if (openSheet) {
    const el = $(openSheet);
    if (el) {
      if (document.activeElement && el.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      el.classList.remove("open");
      el.setAttribute("aria-hidden", "true");
    }
  }
  openSheet = null;
  $("scrim").classList.remove("open");
  const menu = $("btn-menu");
  if (menu) menu.setAttribute("aria-expanded", "false");
}
