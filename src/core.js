"use strict";
/* ============================================================================
   Seclusa Notes — core
   Storage: IndexedDB. Backups: local JSON files (plain or encrypted).
   ========================================================================== */

const BACKUP_FORMAT = "seclusa-notes";
const BACKUP_VERSION = 2;
const DB_NAME = "seclusa-notes";
const LEGACY_DB_NAME = "another-notes-app";

const STATUS = { ACTIVE: 0, ARCHIVED: 1, DELETED: 2 };
const PINNED = { CANT_PIN: 0, UNPINNED: 1, PINNED: 2 };
const TYPE = { TEXT: 0, LIST: 1, DRAW: 2 };
const SORT_FIELD = { ADDED: 0, MODIFIED: 1, TITLE: 2, CUSTOM: 3 };
const SORT_DIR = { ASC: 0, DESC: 1 };
const BULLET = "•";

const ORDER_STEP = 1024;
const ORDER_MIN_GAP = 1e-6;

const $ = (id) => document.getElementById(id);

class BadData extends Error {}

/* ------------------------------------------------------------------- dates */
function fmtDate(ms) {
  return new Date(ms).toISOString();
}

/* Accepts an epoch ms number, an ISO-8601 instant, or a bare yyyy-MM-dd
   (treated as local midnight so date-only strings stay on the user's day). */
function parseDate(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val !== "string") throw new BadData("unparseable date");
  const trimmed = val.trim();
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (bare) {
    const y = Number(bare[1]), mo = Number(bare[2]), d = Number(bare[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) throw new BadData("unparseable date: " + val);
    const local = new Date(y, mo - 1, d);
    if (local.getFullYear() !== y || local.getMonth() !== mo - 1 || local.getDate() !== d) {
      throw new BadData("unparseable date: " + val);
    }
    return local.getTime();
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) throw new BadData("unparseable date: " + val);
  return ms;
}

function showDate(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  const d = new Date(ms);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const loc = (typeof i18n !== "undefined" && i18n.tag) || undefined;
  const time = d.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" });
  if (sameDay) return time;
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString(loc, {
    day: "numeric", month: "short", year: sameYear ? undefined : "numeric",
  }) + " " + time;
}

/* ----------------------------------------------------------- manual order */
function validOrder(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function orderOf(note) {
  return note && typeof note.order === "number" && Number.isFinite(note.order) ? note.order : 0;
}

/* Computes a numeric sort key strictly between `low` and `high`.
   Returns null when the gap is too narrow and the list should be renumbered. */
function orderBetween(low, high) {
  const hasLow = typeof low === "number" && Number.isFinite(low);
  const hasHigh = typeof high === "number" && Number.isFinite(high);
  if (!hasLow && !hasHigh) return 0;
  if (!hasLow) return high - ORDER_STEP;
  if (!hasHigh) return low + ORDER_STEP;
  if (low === high) return low;
  const gap = high - low;
  if (!Number.isFinite(gap) || Math.abs(gap) <= ORDER_MIN_GAP) return null;
  const mid = low + gap / 2;
  if (mid === low || mid === high) return null;
  return mid;
}

/* ------------------------------------------------------------ note helpers */
function blankMetadata() { return { kind: "blank" }; }
function listMetadata(checked) { return { kind: "list", checked: checked || [] }; }

function listItems(note) {
  if (note.type !== TYPE.LIST) return [];
  const checked = Array.isArray(note.metadata?.checked) ? note.metadata.checked : [];
  const lines = String(note.content || "").split("\n");
  if (lines.length === 1 && lines[0] === "" && checked.length === 0) return [];
  return lines.map((text, i) => ({
    content: text,
    checked: checked[i] === true,
  }));
}

function notePreview(note) {
  if (note.type === TYPE.DRAW) return "[Drawing]";
  if (note.type === TYPE.LIST) {
    return listItems(note)
      .map((it) => (it.checked ? "[x] " : "[ ] ") + it.content)
      .join("\n");
  }
  return note.content;
}

function asTextNote(note, keepChecked = true) {
  if (note.type === TYPE.TEXT) return note;
  const items = listItems(note);
  const kept = items.filter((it) => keepChecked || !it.checked);
  const allBlank = items.every((it) => it.content === "");
  const content = allBlank ? "" : kept.map((it) => BULLET + " " + it.content).join("\n");
  return { ...note, type: TYPE.TEXT, content, metadata: blankMetadata() };
}

function asListNote(note) {
  if (note.type === TYPE.LIST) return note;
  const items = note.content === "" ? [] : note.content.split("\n").map((text) => {
    const trimmed = text.trim();
    return trimmed.startsWith(BULLET) ? trimmed.slice(BULLET.length).trim() : trimmed;
  });
  return {
    ...note,
    type: TYPE.LIST,
    content: items.join("\n"),
    metadata: listMetadata(items.map(() => false)),
  };
}

function normalizeNote(note) {
  if (!note.metadata || typeof note.metadata !== "object") note.metadata = blankMetadata();
  if (typeof note.title !== "string") note.title = "";
  if (typeof note.content !== "string") note.content = "";
  if (note.type === TYPE.TEXT && note.metadata.kind !== "blank") {
    note.metadata = blankMetadata();
  }
  if (note.type === TYPE.LIST) {
    const items = note.content === "" ? [] : note.content.split("\n");
    const existing = Array.isArray(note.metadata.checked) ? note.metadata.checked : [];
    const checked = existing.slice(0, items.length);
    while (checked.length < items.length) checked.push(false);
    note.metadata = listMetadata(checked);
  }
  if (note.type === TYPE.DRAW && note.metadata.kind !== "draw") {
    note.metadata = { kind: "draw", data: "" };
  }
  if (validOrder(note.order) === null) note.order = 0;
  if ("rank" in note) delete note.rank;
  if (!Array.isArray(note.labels)) note.labels = [];
  if (note.status !== STATUS.ACTIVE) note.pinned = PINNED.CANT_PIN;
  else if (note.pinned === PINNED.CANT_PIN) note.pinned = PINNED.UNPINNED;
  return note;
}
