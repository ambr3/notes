/* ------------------------------------------------------------- recurrence
   Local-time repeating schedules and reminder helpers for Seclusa Notes.
   Native schedule shape:
     { freq: "DAILY", every }
     { freq: "WEEKLY", every, weekdays: [0..6] }
     { freq: "MONTHLY", every, dayOfMonth: 1..31 }
     { freq: "MONTHLY", every, weekday: 0..6, ordinal: 1..5 }
     { freq: "YEARLY", every, month: 1..12, dayOfMonth: 1..31 }
   Timestamps are stored as UTC epoch ms; occurrences step in device local time. */
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LEGACY_DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const VALID_FREQS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];
const MAX_INTERVAL = 100000;

const REC = {
  daily: (every = 1) => ({ freq: "DAILY", every }),
  weekly: (weekdays, every = 1) => ({
    freq: "WEEKLY",
    every,
    weekdays: [...new Set(weekdays)].sort((a, b) => a - b),
  }),
  monthlyDate: (dayOfMonth, every = 1) => ({ freq: "MONTHLY", every, dayOfMonth }),
  monthlyWeekday: (ordinal, weekday, every = 1) => ({ freq: "MONTHLY", every, weekday, ordinal }),
  yearly: (month, dayOfMonth, every = 1) => ({ freq: "YEARLY", every, month, dayOfMonth }),
};

function clampInterval(v) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_INTERVAL);
}

/* Parses a legacy repeat rule string from older v1 backups into a native
   recurrence object. Returns null for empty or unsupported rules. */
function parseLegacyRepeat(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 512) return null;
  const fields = {};
  for (const part of trimmed.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    fields[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim();
  }
  const freq = (fields.FREQ || "").toUpperCase();
  if (!VALID_FREQS.includes(freq)) return null;
  const every = clampInterval(fields.INTERVAL || 1);

  if (freq === "DAILY") return REC.daily(every);

  if (freq === "WEEKLY") {
    const weekdays = [];
    if (fields.BYDAY) {
      const tokens = fields.BYDAY.split(",").slice(0, 14);
      for (const tok of tokens) {
        const idx = LEGACY_DAY_CODES.indexOf(tok.trim().toUpperCase().slice(-2));
        if (idx >= 0 && !weekdays.includes(idx)) weekdays.push(idx);
      }
      weekdays.sort((a, b) => a - b);
    }
    return { freq: "WEEKLY", every, weekdays };
  }

  if (freq === "MONTHLY") {
    if (fields.BYDAY) {
      const tok = fields.BYDAY.split(",")[0].trim().toUpperCase();
      const m = /^([+-]?\d+)?([A-Z]{2})$/.exec(tok);
      if (m) {
        const weekday = LEGACY_DAY_CODES.indexOf(m[2]);
        const ordinal = m[1] ? parseInt(m[1], 10) : 1;
        if (weekday >= 0 && Number.isFinite(ordinal) && ordinal >= 1 && ordinal <= 5) {
          return REC.monthlyWeekday(ordinal, weekday, every);
        }
      }
    }
    const dayOfMonth = parseInt(fields.BYMONTHDAY, 10);
    return Number.isFinite(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31
      ? REC.monthlyDate(dayOfMonth, every)
      : { freq: "MONTHLY", every };
  }

  const month = parseInt(fields.BYMONTH, 10);
  const dayOfMonth = parseInt(fields.BYMONTHDAY, 10);
  const out = { freq: "YEARLY", every };
  if (Number.isFinite(month) && month >= 1 && month <= 12) out.month = month;
  if (Number.isFinite(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31) out.dayOfMonth = dayOfMonth;
  return out;
}

/* Validates and normalises either a native recurrence object or an older
   stored shape (interval/byday/bymonthday/bymonth/nth or legacy rule string). */
function normalizeRecurrence(raw) {
  if (raw == null) return null;
  if (typeof raw === "string") return parseLegacyRepeat(raw);
  if (typeof raw !== "object") return null;

  const freq = typeof raw.freq === "string" ? raw.freq.toUpperCase() : "";
  if (!VALID_FREQS.includes(freq)) return null;
  const rawEvery = raw.every !== undefined ? raw.every : raw.interval;
  if (rawEvery !== undefined && rawEvery !== null) {
    if (typeof rawEvery !== "number" || !Number.isFinite(rawEvery) || rawEvery < 1 || rawEvery > MAX_INTERVAL) {
      return null;
    }
  }
  const every = clampInterval(rawEvery == null ? 1 : rawEvery);

  if (freq === "DAILY") return { freq: "DAILY", every };

  if (freq === "WEEKLY") {
    const src = Array.isArray(raw.weekdays) ? raw.weekdays : (Array.isArray(raw.byday) ? raw.byday : []);
    const weekdays = [];
    for (const d of src.slice(0, 14)) {
      if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 6) return null;
      if (!weekdays.includes(d)) weekdays.push(d);
    }
    weekdays.sort((a, b) => a - b);
    return { freq: "WEEKLY", every, weekdays };
  }

  if (freq === "MONTHLY") {
    const rawWeekday = raw.weekday !== undefined ? raw.weekday : raw.byday;
    if (rawWeekday !== undefined && rawWeekday !== null) {
      if (typeof rawWeekday !== "number" || !Number.isInteger(rawWeekday) || rawWeekday < 0 || rawWeekday > 6) {
        return null;
      }
      const rawOrd = raw.ordinal !== undefined ? raw.ordinal : raw.nth;
      const ordinal = rawOrd == null ? 1 : parseInt(rawOrd, 10);
      if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > 5) return null;
      return { freq: "MONTHLY", every, weekday: rawWeekday, ordinal };
    }
    const rawDom = raw.dayOfMonth !== undefined ? raw.dayOfMonth : raw.bymonthday;
    if (rawDom !== undefined && rawDom !== null) {
      const dom = parseInt(rawDom, 10);
      if (!Number.isInteger(dom) || dom < 1 || dom > 31) return null;
      return { freq: "MONTHLY", every, dayOfMonth: dom };
    }
    return { freq: "MONTHLY", every };
  }

  const out = { freq: "YEARLY", every };
  const rawMonth = raw.month !== undefined ? raw.month : raw.bymonth;
  const rawDom = raw.dayOfMonth !== undefined ? raw.dayOfMonth : raw.bymonthday;
  if (rawMonth !== undefined && rawMonth !== null) {
    const mo = parseInt(rawMonth, 10);
    if (!Number.isInteger(mo) || mo < 1 || mo > 12) return null;
    out.month = mo;
  }
  if (rawDom !== undefined && rawDom !== null) {
    const dom = parseInt(rawDom, 10);
    if (!Number.isInteger(dom) || dom < 1 || dom > 31) return null;
    out.dayOfMonth = dom;
  }
  return out;
}

/* Returns the Nth occurrence of `weekday` (0=Sun..6=Sat) in `year`/`month`
   (0-indexed), or null if the month has fewer than `ordinal` occurrences. */
function nthWeekdayOfMonth(year, month, weekday, ordinal) {
  const firstDay = new Date(year, month, 1).getDay();
  const delta = (weekday - firstDay + 7) % 7;
  const day = 1 + delta + (ordinal - 1) * 7;
  const date = new Date(year, month, day);
  return date.getMonth() === month ? date : null;
}

function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

/* First occurrence strictly after `afterMs`, preserving the local wall-clock
   time (including milliseconds) of `startMs`. Returns epoch ms or null. */
function nextOccurrence(rawRec, startMs, afterMs, limitYears = 12) {
  const rec = normalizeRecurrence(rawRec);
  if (!rec) return null;
  const step = rec.every || 1;
  const base = new Date(startMs);
  const hh = base.getHours(), mm = base.getMinutes(), ss = base.getSeconds(), ms = base.getMilliseconds();
  const atLocal = (y, mo, da) => new Date(y, mo, da, hh, mm, ss, ms).getTime();
  const maxYear = new Date(afterMs).getFullYear() + limitYears;
  let iterations = 0;
  const checkBudget = () => {
    if (++iterations > 20000) throw new Error("recurrence search exhausted");
  };

  if (rec.freq === "DAILY") {
    let cursor = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    while (cursor.getFullYear() <= maxYear) {
      const t = atLocal(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      if (t > afterMs) return t;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + step);
      checkBudget();
    }
    return null;
  }

  if (rec.freq === "WEEKLY") {
    const picked = rec.weekdays && rec.weekdays.length ? rec.weekdays : [base.getDay()];
    // Order Monday..Sunday so a Monday-anchored week walks in calendar order.
    const ordered = picked.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const offsetFromMon = (base.getDay() + 6) % 7;
    let monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offsetFromMon);
    while (monday.getFullYear() <= maxYear) {
      for (const wd of ordered) {
        const dayOffset = (wd + 6) % 7;
        const t = atLocal(monday.getFullYear(), monday.getMonth(), monday.getDate() + dayOffset);
        if (t > afterMs) return t;
      }
      monday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7 * step);
      checkBudget();
    }
    return null;
  }

  if (rec.freq === "MONTHLY") {
    let year = base.getFullYear();
    let month = base.getMonth();
    while (year <= maxYear) {
      let day = null;
      if (rec.weekday !== undefined && rec.weekday !== null) {
        const hit = nthWeekdayOfMonth(year, month, rec.weekday, rec.ordinal || 1);
        if (hit) day = hit.getDate();
      } else {
        const targetDay = rec.dayOfMonth || base.getDate();
        if (targetDay <= daysInMonth(year, month)) day = targetDay;
      }
      if (day !== null) {
        const t = atLocal(year, month, day);
        if (t > afterMs) return t;
      }
      const nextMonth = month + step;
      year += Math.floor(nextMonth / 12);
      month = nextMonth % 12;
      checkBudget();
    }
    return null;
  }

  if (rec.freq === "YEARLY") {
    let year = base.getFullYear();
    const month = (rec.month || base.getMonth() + 1) - 1;
    const dom = rec.dayOfMonth || base.getDate();
    while (year <= maxYear) {
      if (dom <= daysInMonth(year, month)) {
        const t = atLocal(year, month, dom);
        if (t > afterMs) return t;
      }
      year += step;
      checkBudget();
    }
    return null;
  }

  return null;
}

function describeRecurrence(rawRec) {
  const rec = normalizeRecurrence(rawRec);
  if (!rec) return "";
  const every = rec.every || 1;
  switch (rec.freq) {
    case "DAILY":
      return every === 1 ? "Daily" : "Every " + every + " days";
    case "WEEKLY":
      if (every !== 1) return "Every " + every + " weeks";
      if (rec.weekdays && rec.weekdays.length) {
        if (rec.weekdays.length === 7) return tr("recurrence_daily");
        if (rec.weekdays.length === 5 && !rec.weekdays.includes(0) && !rec.weekdays.includes(6)) {
          return tr("recurrence_weekdays");
        }
        if (rec.weekdays.length === 2 && rec.weekdays.includes(0) && rec.weekdays.includes(6)) {
          return tr("recurrence_weekends");
        }
        return rec.weekdays.map((d) => DAY_SHORT[d]).join(", ");
      }
      return "Weekly";
    case "MONTHLY":
      if (rec.weekday !== undefined && rec.weekday !== null) {
        const ord = rec.ordinal || 1;
        const label = ["", "first", "second", "third", "fourth", "last"][ord] || ord + "th";
        return "Monthly on the " + label + " " + DAY_NAMES[rec.weekday];
      }
      return every === 1 ? "Monthly" : "Every " + every + " months";
    case "YEARLY":
      return every === 1 ? "Yearly" : "Every " + every + " years";
    default:
      return "Repeats";
  }
}

/* ----------------------------------------------------------- reminder model */
class BadReminder extends Error {}

function createReminder(start, recurrence) {
  const rec = recurrence ? normalizeRecurrence(recurrence) : null;
  if (recurrence && !rec) throw new BadReminder("Unsupported repeat schedule.");
  let next = start;
  if (rec) {
    const found = nextOccurrence(rec, start, start - 1);
    if (!found) throw new BadReminder("Recurring reminder has no events.");
    next = found;
  }
  return { start, recurrence: rec, next, count: 1, done: false };
}

function findNextReminder(r) {
  if (!r.recurrence) return r;
  const found = nextOccurrence(r.recurrence, r.start, r.next);
  if (!found) return r;
  return { ...r, next: found, count: r.count + 1, done: false };
}

function postponeReminder(r, when) {
  if (r.recurrence) throw new BadReminder("Cannot postpone a recurring reminder.");
  if (r.done) throw new BadReminder("Cannot postpone a reminder marked done.");
  if (!(when > r.next)) throw new BadReminder("Postponed time must be later.");
  return { ...r, next: when };
}

const markReminderDone = (r) => ({ ...r, done: true });

const isOverdue = (r, now) => !r.done && r.next <= now;

function reminderUsable(r) {
  if (!r || typeof r !== "object") return false;
  if (typeof r.next !== "number" || !Number.isFinite(r.next)) return false;
  if (r.start != null && (typeof r.start !== "number" || !Number.isFinite(r.start))) return false;
  if (r.recurrence == null) return true;
  return normalizeRecurrence(r.recurrence) !== null;
}

function normalizeReminder(r) {
  if (!reminderUsable(r)) return null;
  return {
    start: typeof r.start === "number" && Number.isFinite(r.start) ? r.start : r.next,
    next: r.next,
    recurrence: r.recurrence == null ? null : normalizeRecurrence(r.recurrence),
    count: Math.max(1, parseInt(r.count, 10) || 1),
    done: r.done === true,
  };
}

const reminderKey = (noteId, next) => noteId + "@" + next;

function describeReminder(r) {
  const when = showDate(r.next);
  if (r.done) return when + " · " + tr("reminder_done");
  if (isOverdue(r, Date.now())) return tr("reminder_overdue") + " · " + when;
  const rec = describeRecurrence(r.recurrence);
  return rec ? when + " · " + rec : when;
}
