/* Tests for the pure logic in ../src/.
   No dependencies, no test framework: run with `node test/logic.test.mjs`.

   The functions under test live in browser scripts, so they are pulled out by
   brace matching and evaluated in isolation with a small set of stubs. That
   keeps the tests honest about the real source rather than a copy. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const ORDER = ["core.js", "crypto.js", "recurrence.js", "i18n.js", "db.js",
  "store.js", "ui.js", "main.js"];
const source = ORDER.map((f) => readFileSync(join(here, "..", "src", f), "utf8")).join("\n");

/* Slice a top-level declaration out of the source. A one-line declaration,
   including an arrow returning an object literal, is taken verbatim. */
function pick(name) {
  const m = new RegExp("^(?:const |function |let |class |async function )" + name + "\\b", "m").exec(source);
  if (!m) throw new Error("not found in src/: " + name);
  const start = m.index;
  const nl = source.indexOf("\n", start);
  const firstLine = source.slice(start, nl);
  if (firstLine.trimEnd().endsWith(";")) return firstLine;
  const brace = source.indexOf("{", start);
  if (brace < 0 || brace > nl) return firstLine;
  let depth = 0;
  for (let k = brace; k < source.length; k++) {
    if (source[k] === "{") depth++;
    else if (source[k] === "}") { depth--; if (depth === 0) return source.slice(start, k + 1); }
  }
  throw new Error("unbalanced braces: " + name);
}

const PARTS = [
  "ORDER_STEP", "ORDER_MIN_GAP", "validOrder", "orderOf", "orderBetween",
  "fmtDate", "parseDate", "showDate",
  "blankMetadata", "listMetadata", "listItems", "notePreview", "asTextNote",
  "asListNote", "normalizeNote", "clampText", "enumValue",
  "exportNote", "exportReminder", "parseMetadata", "importNote", "importReminder",
  "serialize", "unpackBackup", "BadData",
  "DAY_NAMES", "DAY_SHORT", "LEGACY_DAY_CODES", "VALID_FREQS", "MAX_INTERVAL",
  "REC", "clampInterval", "parseLegacyRepeat", "normalizeRecurrence",
  "nthWeekdayOfMonth", "daysInMonth", "nextOccurrence", "describeRecurrence",
  "BadReminder", "createReminder", "findNextReminder", "postponeReminder",
  "markReminderDone", "isOverdue", "reminderUsable", "normalizeReminder",
  "reminders", "imageFileName", "sanitizeView",
  "toBase64", "fromBase64", "backupFail", "cryptoBox", "isEncryptedContainer",
  "MIN_PASSWORD_LENGTH", "PBKDF2_HASH", "ENCRYPTED_VERSION",
  "EXPORT_SALT_BYTES", "PBKDF2_ITERATIONS", "PBKDF2_MAX_ITERATIONS", "GCM_IV_BYTES",
  "IMPORT_MAX_FILE_BYTES", "IMPORT_MAX_NOTES", "IMPORT_MAX_LABELS",
  "IMPORT_MAX_TITLE", "IMPORT_MAX_CONTENT", "IMPORT_MAX_LABEL_NAME", "IMPORT_MAX_LABELS_PER_NOTE",
  "IMPORT_MAX_DRAWING_CHARS", "validDrawing",
];

const PRELUDE = `
const BACKUP_FORMAT = "seclusa-notes";
const BACKUP_VERSION = 2;
const STATUS = { ACTIVE: 0, ARCHIVED: 1, DELETED: 2 };
const PINNED = { CANT_PIN: 0, UNPINNED: 1, PINNED: 2 };
const TYPE = { TEXT: 0, LIST: 1, DRAW: 2 };
const SORT_FIELD = { ADDED: 0, MODIFIED: 1, TITLE: 2, CUSTOM: 3 };
const SORT_DIR = { ASC: 0, DESC: 1 };
const BULLET = "\\u2022";
const tr = (k) => k;
const STORE = {
  notes: new Map(),
  labels: new Map(),
  nextId: 1,
  withReminder() {
    const out = [];
    for (const n of this.notes.values()) if (n.reminder && n.status !== STATUS.DELETED) out.push(n);
    return out;
  },
};
const store = STORE;
const timers = [];
let nextTimerId = 1;
const setTimeout = (fn, delay) => {
  const id = nextTimerId++;
  timers.push({ id, fn, delay, cleared: false });
  return id;
};
const clearTimeout = (id) => {
  const hit = timers.find((t) => t.id === id);
  if (hit) hit.cleared = true;
};
`;

const load = new Function(
  "TextEncoder", "TextDecoder", "crypto", "Blob", "BlobBuilder",
  "CompressionStream", "Response", "btoa", "atob",
  PRELUDE + PARTS.map(pick).join("\n") +
  "\nreturn {ORDER_STEP,ORDER_MIN_GAP,validOrder,orderOf,orderBetween,fmtDate,parseDate,showDate," +
  "listItems,notePreview,asTextNote,asListNote,normalizeNote,clampText,enumValue," +
  "exportNote,exportReminder,importNote,importReminder,serialize,unpackBackup," +
  "REC,parseLegacyRepeat,normalizeRecurrence,nextOccurrence,describeRecurrence," +
  "createReminder,findNextReminder,postponeReminder,markReminderDone,isOverdue," +
  "reminderUsable,normalizeReminder,reminders,timers,imageFileName,sanitizeView," +
  "toBase64,fromBase64,cryptoBox,isEncryptedContainer," +
  "listMetadata,blankMetadata,BadData,PBKDF2_ITERATIONS,PBKDF2_MAX_ITERATIONS," +
  "EXPORT_SALT_BYTES,GCM_IV_BYTES,IMPORT_MAX_NOTES,IMPORT_MAX_LABELS,IMPORT_MAX_DRAWING_CHARS,validDrawing,STORE};"
)(TextEncoder, TextDecoder, webcrypto, Blob, undefined, undefined, undefined, btoa, atob);

let passed = 0;
const failures = [];
function check(name, condition, detail) {
  if (condition) passed++;
  else failures.push(name + (detail ? " :: " + detail : ""));
}
const eq = (name, actual, expected) =>
  check(name, Object.is(actual, expected), "got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected));

/* ----------------------------------------------------------- manual order */
{
  let prev = null;
  const ascending = [];
  for (let i = 0; i < 2000; i++) {
    prev = load.orderBetween(prev, null);
    ascending.push(prev);
  }
  let ordered = true;
  for (let i = 1; i < ascending.length; i++) {
    if (ascending[i - 1] >= ascending[i]) ordered = false;
  }
  check("manual order stays strictly increasing over 2000 appends", ordered);
  eq("appended order keys are unique", new Set(ascending).size, 2000);

  eq("inserting before first note steps downward", load.orderBetween(null, 0), -load.ORDER_STEP);
  eq("inserting with no neighbours starts at 0", load.orderBetween(null, null), 0);
  eq("midpoint between 0 and 1024 is 512", load.orderBetween(0, 1024), 512);
  eq("identical bounds return the bound", load.orderBetween(5, 5), 5);
  eq("too-narrow gap returns null to trigger renumbering", load.orderBetween(1, 1 + 1e-8), null);

  let lo = 0, hi = load.ORDER_STEP;
  let midpointCount = 0;
  let boundsOk = true;
  for (let i = 0; i < 40; i++) {
    const mid = load.orderBetween(lo, hi);
    if (mid === null) break;
    midpointCount++;
    if (!(lo < mid && mid < hi)) boundsOk = false;
    if (i % 2 === 0) lo = mid; else hi = mid;
  }
  check("interleaved midpoint insertions stay strictly between bounds", boundsOk && midpointCount >= 20);
  eq("validOrder accepts finite numbers", load.validOrder(-42.5), -42.5);
  eq("validOrder rejects NaN", load.validOrder(NaN), null);
  eq("validOrder rejects Infinity", load.validOrder(Infinity), null);
  eq("validOrder rejects strings", load.validOrder("10"), null);
  eq("orderOf falls back to 0 when missing", load.orderOf({}), 0);
}

/* ---------------------------------------------------------- date handling */
{
  const re = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  let good = true;
  for (let i = 0; i < 500; i++) {
    const ms = Math.floor(Math.random() * 4e12);
    const s = load.fmtDate(ms);
    if (!re.test(s)) good = false;
    if (Math.abs(load.parseDate(s) - ms) > 1) good = false;
  }
  check("ISO UTC date format round trips cleanly", good);
  eq("epoch formats correctly", load.fmtDate(0), "1970-01-01T00:00:00.000Z");

  const local = new Date(2025, 0, 10, 0, 0, 0, 0);
  eq("date-only input is read as local midnight", load.parseDate("2025-01-10"), local.getTime());

  let badCal = false;
  try { load.parseDate("2025-02-30"); } catch (e) { badCal = e instanceof Error; }
  check("impossible calendar dates throw", badCal);

  let throws = false;
  try { load.parseDate("not a date"); } catch (e) { throws = e instanceof Error; }
  check("unparseable dates throw", throws);
}

/* ------------------------------------------------------------- recurrence */
{
  const norm = load.normalizeRecurrence, next = load.nextOccurrence;

  const daily = norm(load.REC.daily(1));
  check("daily schedule normalises", daily.freq === "DAILY" && daily.every === 1);
  eq("custom daily interval is preserved", norm(load.REC.daily(3)).every, 3);
  eq("weekly weekdays survive", norm(load.REC.weekly([5, 1, 3])).weekdays.join(), "1,3,5");
  eq("biweekly schedule preserves interval", norm(load.REC.weekly([0, 6], 2)).every, 2);
  eq("monthly day-of-month survives", norm(load.REC.monthlyDate(15)).dayOfMonth, 15);
  const nth = norm(load.REC.monthlyWeekday(2, 5));
  check("monthly weekday ordinal survives", nth.weekday === 5 && nth.ordinal === 2);
  eq("yearly schedule survives", norm(load.REC.yearly(12, 25)).month, 12);

  // Legacy backup string & field compatibility.
  eq("legacy daily string parses", load.parseLegacyRepeat("FREQ=DAILY;INTERVAL=2").every, 2);
  eq("legacy weekly string parses", load.parseLegacyRepeat("FREQ=WEEKLY;BYDAY=MO,WE,FR").weekdays.join(), "1,3,5");
  const legNth = load.parseLegacyRepeat("FREQ=MONTHLY;BYDAY=2FR");
  check("legacy monthly weekday parses", legNth.weekday === 5 && legNth.ordinal === 2);
  eq("legacy object fields normalise", norm({ freq: "WEEKLY", interval: 2, byday: [0, 6] }).weekdays.join(), "0,6");

  eq("null recurrence stays null", norm(null), null);
  eq("empty legacy string parses to null", load.parseLegacyRepeat(""), null);
  eq("unknown frequency is rejected", norm({ freq: "NONSENSE" }), null);
  eq("an oversized legacy rule is rejected", load.parseLegacyRepeat("FREQ=DAILY;" + "X".repeat(600)), null);

  // Daily keeps local wall-clock time and steps whole days.
  const start = new Date(2025, 0, 15, 9, 30, 0, 0).getTime();
  const d = new Date(next(load.REC.daily(2), start, start));
  check("daily +2 keeps its time of day", d.getDate() === 17 && d.getHours() === 9 && d.getMinutes() === 30,
    d.toString());

  // Weekly on named days walks the week in calendar order.
  const wStart = new Date(2025, 0, 6, 8, 0, 0, 0).getTime();
  const weekly = load.REC.weekly([1, 3, 5]);
  let cursor = wStart;
  const days = [];
  for (let i = 0; i < 6; i++) { cursor = next(weekly, wStart, cursor); days.push(new Date(cursor).getDay()); }
  check("weekly lands only on listed days", days.every((x) => [1, 3, 5].includes(x)), days.join());
  eq("first occurrence after cursor skips cursor itself", days[0], 3);

  // Saturday+Sunday fires Saturday first in a Monday-anchored week.
  const satSunStart = new Date(2026, 2, 14, 15, 45, 0, 0).getTime();
  const satSun = load.REC.weekly([0, 6]);
  const first = new Date(next(satSun, satSunStart, satSunStart - 1));
  check("Sat+Sun fires on the Saturday", first.getDay() === 6 && first.getDate() === 14, first.toString());

  // Months lacking the day are skipped rather than clamped.
  const jan31 = new Date(2025, 0, 31, 12, 0, 0, 0).getTime();
  const mar = new Date(next(load.REC.monthlyDate(31), jan31,
    new Date(2025, 0, 31, 13, 0, 0).getTime()));
  check("Jan 31 skips February and lands on Mar 31", mar.getMonth() === 2 && mar.getDate() === 31, mar.toString());

  // An impossible rule terminates and returns null.
  eq("an impossible rule yields null", next(load.REC.yearly(2, 30), jan31, jan31), null);

  // Translated recurrence labels use i18n keys.
  eq("weekday label is translated",
    load.describeRecurrence(load.REC.weekly([1, 2, 3, 4, 5])), "recurrence_weekdays");
  eq("weekend label is translated",
    load.describeRecurrence(load.REC.weekly([0, 6])), "recurrence_weekends");
  eq("seven days reads as daily",
    load.describeRecurrence(load.REC.weekly([0, 1, 2, 3, 4, 5, 6])), "recurrence_daily");
}

/* -------------------------------------------------------- reminder model */
{
  const create = load.createReminder, advance = load.findNextReminder;
  const once = create(new Date(2026, 0, 5, 9, 0, 0).getTime(), null);
  check("a one-off reminder points at its start", once.next === once.start && once.count === 1);
  check("a one-off never advances", advance(once) === once);
  check("overdue is detected", load.isOverdue({ ...once, next: once.next - 1 }, once.next) === true);
  check("a done reminder is not overdue", load.isOverdue({ ...once, done: true }, once.next) === false);
  check("markReminderDone does not mutate its input", load.markReminderDone(once).done === true && once.done === false);

  let why = "";
  try { load.postponeReminder({ ...once, done: true }, once.next + 86400000); } catch (e) { why = "done"; }
  eq("cannot postpone a done reminder", why, "done");
  why = "";
  try { load.postponeReminder(once, once.next); } catch (e) { why = "later"; }
  eq("postponing must move forward", why, "later");
  why = "";
  try { load.postponeReminder(create(once.start, load.REC.daily(1)), once.next + 1); } catch (e) { why = "recur"; }
  eq("cannot postpone a recurring reminder", why, "recur");

  let safe = true;
  for (const ms of [0, 1, 250, 450, 999]) {
    const start = new Date(2026, 5, 10, 9, 15, 30, ms).getTime();
    const r = create(start, load.REC.daily(1));
    if (r.next < r.start) safe = false;
    const nextR = advance(r);
    if (!(nextR.next > r.next) || nextR.count !== 2) safe = false;
  }
  check("first occurrence never precedes the series start", safe);
}

/* ------------------------------------------------ export / import schema */
{
  const note = {
    id: 1, type: 0, title: "Hello", content: "World", metadata: { kind: "blank" },
    added: Date.UTC(2024, 0, 2, 3, 4, 5, 6), modified: Date.UTC(2024, 0, 2, 3, 4, 5, 7),
    order: 2048, status: 0, pinned: 1, labels: [7, 8], reminder: null,
  };
  const exported = load.exportNote(note);
  eq("added is an ISO UTC string", exported.added, "2024-01-02T03:04:05.006Z");
  eq("text metadata is structured blank object", exported.metadata.kind, "blank");
  eq("order is kept", exported.order, 2048);
  check("a null reminder is omitted", !("reminder" in exported));

  const listNote = {
    ...note, id: 2, type: 1, content: "a\nb\nc",
    metadata: { kind: "list", checked: [true, false, true] },
  };
  eq("list metadata is structured object", load.exportNote(listNote).metadata.checked.join(), "true,false,true");

  load.STORE.notes.clear();
  load.STORE.labels.clear();
  load.STORE.notes.set(1, note);
  load.STORE.labels.set(7, { id: 7, name: "work", hidden: false });
  const doc = JSON.parse(load.serialize());
  eq("backup format is seclusa-notes", doc.format, "seclusa-notes");
  eq("backup schema version is 2", doc.version, 2);
  check("notes are exported as an array", Array.isArray(doc.notes) && doc.notes[0].title === "Hello");
  check("labels are exported as an array", Array.isArray(doc.labels) && doc.labels[0].name === "work");

  const unpackedV2 = load.unpackBackup(doc);
  eq("v2 unpack yields 1 note", unpackedV2.noteEntries.length, 1);
  eq("v2 unpack yields 1 label", unpackedV2.labelEntries.length, 1);
  eq("v2 unpack is not future version", unpackedV2.futureVersion, false);

  // Older v1 wrapped backup still unpacks cleanly.
  const v1Wrapped = {
    format: "seclusa-notes",
    version: 1,
    notes: {
      version: 5,
      notes: {
        "1": {
          type: 1, title: "Old", content: "a\nb",
          metadata: '{"checked":[true,false]}',
          added: "2024-01-02T03:04:05.006Z", modified: "2024-01-02T03:04:05.007Z",
          status: 0, pinned: 1, labels: [7],
        },
      },
      labels: { "7": { name: "old-label", hidden: false } },
    },
  };
  const unpackedV1 = load.unpackBackup(v1Wrapped);
  eq("legacy v1 wrapped backup unpacks notes", unpackedV1.noteEntries.length, 1);
  const importedOld = load.importNote(unpackedV1.noteEntries[0][1]);
  eq("legacy stringified list metadata imports cleanly", importedOld.metadata.checked.join(), "true,false");
  eq("legacy note without numeric order imports with null order for assignment", importedOld.order, null);

  const back = load.importNote(doc.notes[0]);
  check("a text note round trips", back.title === "Hello" && back.content === "World");
  check("timestamps round trip", back.added === note.added && back.modified === note.modified);
  eq("order round trips", back.order, 2048);
  eq("labels round trip", back.labels.join(), "7,8");

  const bl = load.importNote(load.exportNote(listNote));
  check("list metadata round trips", bl.metadata.kind === "list"
    && bl.metadata.checked.join() === "true,false,true", bl.metadata.checked.join());
  eq("listItems yields every row", load.listItems(bl).length, 3);

  const png = "data:image/png;base64,iVBORw0KGgo=";
  const drawRecord = (data) => ({
    type: 2, title: "", content: "", added: 0, modified: 0,
    metadata: { kind: "draw", data }, status: 0, pinned: 1, labels: [],
  });
  eq("an imported PNG drawing is kept", load.importNote(drawRecord(png)).metadata.data, png);
  eq("an imported non-PNG drawing is dropped",
    load.importNote(drawRecord("data:text/html;base64,PGgxPg==")).metadata.data, "");
  eq("an imported drawing with bad characters is dropped",
    load.importNote(drawRecord("data:image/png;base64,AB<script>")).metadata.data, "");
  eq("an oversized imported drawing is dropped",
    load.validDrawing("data:image/png;base64," + "A".repeat(load.IMPORT_MAX_DRAWING_CHARS)), "");

  // List <-> text conversion.
  const asTxt = load.asTextNote({
    ...note, type: 1, content: "one\ntwo",
    metadata: { kind: "list", checked: [true, false] },
  });
  eq("list becomes bulleted text", asTxt.content, "• one\n• two");
  eq("text drops list metadata", asTxt.metadata.kind, "blank");
  eq("checked items are dropped when asked",
    load.asTextNote({
      ...note, type: 1, content: "one\ntwo",
      metadata: { kind: "list", checked: [true, false] },
    }, false).content, "• two");
  const asList = load.asListNote({ ...note, content: "• x\ny" });
  eq("bullets are stripped when converting to a list", asList.content, "x\ny");
  eq("converted list items start unchecked", asList.metadata.checked.join(), "false,false");

  // Note normalisation invariants.
  eq("text notes get blank metadata",
    load.normalizeNote({ type: 0, metadata: { kind: "list", checked: [true] }, status: 0, pinned: 1 }).metadata.kind, "blank");
  eq("archived notes cannot be pinned",
    load.normalizeNote({ type: 0, metadata: { kind: "blank" }, status: 1, pinned: 2 }).pinned, 0);
  eq("active notes must be pinnable",
    load.normalizeNote({ type: 0, metadata: { kind: "blank" }, status: 0, pinned: 0 }).pinned, 1);
  eq("checked state is padded to item count",
    load.normalizeNote({ type: 1, metadata: { kind: "list", checked: [true] }, status: 0, pinned: 1, content: "a\nb" })
      .metadata.checked.length, 2);
  eq("checked state is truncated to item count",
    load.normalizeNote({ type: 1, metadata: { kind: "list", checked: [true, true, true] }, status: 0, pinned: 1, content: "a" })
      .metadata.checked.length, 1);
  eq("a list note with no content normalises",
    load.normalizeNote({ type: 1, metadata: null, status: 0, pinned: 1 }).content, "");
  eq("a non-string title becomes empty",
    load.normalizeNote({ type: 0, title: 12, metadata: { kind: "blank" }, status: 0, pinned: 1, content: "" }).title, "");

  // Reminder export / import round trip.
  const start = new Date(2026, 2, 14, 15, 45, 0, 0).getTime();
  const recurring = load.createReminder(start, load.REC.weekly([0, 6]));
  const rs = load.exportReminder(recurring);
  eq("exported recurrence is structured object", rs.recurrence.weekdays.join(), "0,6");
  check("reminder dates are UTC strings", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(rs.start));
  const rb = load.importReminder(rs);
  check("reminder round trips", rb.next === recurring.next && rb.recurrence.weekdays.join() === "0,6");
  const legRb = load.importReminder({
    start: load.fmtDate(start), next: load.fmtDate(start), recurrence: "FREQ=WEEKLY;BYDAY=SU,SA",
  });
  eq("legacy RRULE string in backup reminder imports cleanly", legRb.recurrence.weekdays.join(), "0,6");
  eq("an absent reminder is null", load.importReminder(null), null);
  eq("an absent recurrence is null",
    load.importReminder({ start: load.fmtDate(start), next: load.fmtDate(start) }).recurrence, null);

  let msg = "";
  try {
    load.importReminder({ start: load.fmtDate(start), next: load.fmtDate(start), recurrence: "FREQ=NEVER" });
  } catch (e) { msg = e.message; }
  check("an unsupported recurrence is rejected", /unsupported recurrence/.test(msg), msg);
  let longMsg = "";
  try {
    load.importReminder({
      start: load.fmtDate(start), next: load.fmtDate(start),
      recurrence: "FREQ=DAILY;" + "A".repeat(600),
    });
  } catch (e) { longMsg = e.message; }
  eq("a huge recurrence is rejected without echoing it", longMsg, "unsupported recurrence");
}

/* ------------------------------------------------ stored view and reminders */
{
  const clean = load.sanitizeView(null);
  eq("a missing view uses the notes folder", clean.status, 0);
  eq("a missing view sorts by modified", clean.field, 1);
  const kept = load.sanitizeView({ status: 2, label: 4, search: "milk", field: 2, dir: 0 });
  eq("a real folder is kept", kept.status, 2);
  eq("a real label id is kept", kept.label, 4);
  eq("a real sort field is kept", kept.field, 2);
  eq("search is capped", load.sanitizeView({ search: "x".repeat(3000) }).search.length, 2000);
  eq("a bad status falls back", load.sanitizeView({ status: 9, search: 5 }).status, 0);
  eq("a one-off reminder is usable", load.reminderUsable({ start: 1, next: 2, recurrence: null }), true);
  eq("a reminder needs a real time", load.reminderUsable({ next: "soon" }), false);
  eq("an unknown frequency is rejected",
    load.reminderUsable({ next: 1, recurrence: { freq: "HOURLY" } }), false);
  eq("a drawing file uses the note title", load.imageFileName("Kitchen plan"), "Kitchen plan.png");
  eq("a blank drawing title becomes drawing.png", load.imageFileName("   "), "drawing.png");
  eq("a drawing file name drops line breaks", load.imageFileName("a\r\nb"), "a b.png");

  // Long-horizon reminder scheduling (>6h) schedules a wake-up refresh timer.
  const now = Date.now();
  load.STORE.notes.clear();
  load.timers.length = 0;
  load.reminders.permission = "granted";
  load.STORE.notes.set(1, {
    id: 1, status: 0, reminder: { start: now + load.reminders.MAX_DELAY + 3600000, next: now + load.reminders.MAX_DELAY + 3600000, done: false, recurrence: null, count: 1 },
  });
  load.reminders.reschedule();
  eq("a reminder beyond MAX_DELAY schedules a refresh wake-up", load.reminders._refreshTimer !== null, true);
  eq("refresh wake-up uses MAX_DELAY", load.timers[load.timers.length - 1].delay, load.reminders.MAX_DELAY);
  eq("no per-note timer is created beyond MAX_DELAY", load.reminders._timers.size, 0);

  load.STORE.notes.clear();
  load.reminders.reschedule();
  eq("clearing far reminders cancels the refresh wake-up", load.reminders._refreshTimer, null);
}

/* ------------------------------------------------------- input validation */
{
  eq("text is capped", load.clampText("x".repeat(100), 10).length, 10);
  eq("non-strings collapse safely", load.clampText(null, 10), "");
  const table = { ACTIVE: 0, ARCHIVED: 1, DELETED: 2 };
  eq("a member of the enum passes through", load.enumValue(1, table, 0), 1);
  eq("an unknown enum value falls back", load.enumValue(9, table, 0), 0);
  eq("a non-numeric enum value falls back", load.enumValue("1", table, 0), 0);
}

/* ------------------------------------------------------------- encryption */
{
  const box = load.cryptoBox;
  check("WebCrypto is available", box.supported === true);
  const plain = JSON.stringify({ format: "seclusa-notes", version: 2, notes: [{ id: 1, title: "secret" }], labels: [] });
  const sealed = await box.encrypt(plain, "hunter2");
  eq("salt is 128 bytes", load.fromBase64(sealed.salt).length, load.EXPORT_SALT_BYTES);
  eq("nonce is 12 bytes", load.fromBase64(sealed.nonce).length, load.GCM_IV_BYTES);
  check("nothing is padded", !/[=]/.test(sealed.salt + sealed.nonce + sealed.ciphertext));
  check("nothing is line wrapped", !/\n/.test(sealed.salt + sealed.nonce + sealed.ciphertext));
  eq("encrypt/decrypt round trips", await box.decrypt(sealed, "hunter2"), plain);

  let msg = "";
  try { await box.decrypt(sealed, "wrong"); } catch (e) { msg = e.message; }
  check("a wrong password is rejected", /Wrong password/.test(msg), msg);

  const tampered = { ...sealed, ciphertext: sealed.ciphertext.slice(0, -6) + "AAAAAA" };
  msg = "";
  try { await box.decrypt(tampered, "hunter2"); } catch (e) { msg = e.message; }
  check("tampered ciphertext fails the GCM tag", /Wrong password/.test(msg), msg);

  const twice = await box.encrypt(plain, "hunter2");
  check("salt and nonce are fresh each time",
    twice.salt !== sealed.salt && twice.ciphertext !== sealed.ciphertext);
  eq("iterations are 210000", load.PBKDF2_ITERATIONS, 210000);
  msg = "";
  try {
    await box.deriveKey("hunter2", new Uint8Array(16), {
      iterations: load.PBKDF2_MAX_ITERATIONS + 1,
    });
  } catch (e) { msg = e.message; }
  check("excessive PBKDF2 iterations are rejected", /too many key-derivation rounds/.test(msg), msg);

  check("an encrypted container is recognised", load.isEncryptedContainer(sealed));
  check("a plain export is not", !load.isEncryptedContainer(JSON.parse(plain)));
  check("null is not a container", !load.isEncryptedContainer(null));
  check("a document with notes is not a container",
    !load.isEncryptedContainer({ notes: [], ciphertext: "x", salt: "y", nonce: "z" }));
}

/* ------------------------------------------------------------------ report */
if (failures.length) {
  console.error("FAILED " + failures.length + " of " + (passed + failures.length) + " checks:\n");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log("all " + passed + " checks passed");
