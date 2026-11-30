/* --------------------------------------------------------------- database */
const db = {
  _p: null,
  available: typeof indexedDB !== "undefined" && indexedDB !== null,
  open() {
    if (this._p) return this._p;
    // Private browsing modes and storage-partitioned iframes can leave
    // indexedDB present but refusing to open.
    if (!this.available) return Promise.reject(new Error("IndexedDB unavailable"));
    this._p = new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(DB_NAME, 1); }
      catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("notes")) d.createObjectStore("notes", { keyPath: "id" });
        if (!d.objectStoreNames.contains("labels")) d.createObjectStore("labels", { keyPath: "id" });
        if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => {
        reject(new Error("IndexedDB upgrade blocked"));
        req.onsuccess = () => req.result.close();
      };
    });
    this._p.catch(() => { this._p = null; });
    return this._p;
  },

  /* One-time copy from an older browser database name so existing users keep
     their local notes without creating an empty legacy database on new installs. */
  async _readLegacy(name) {
    if (!this.available || !name || name === DB_NAME) return null;
    try {
      if (typeof indexedDB.databases === "function") {
        const list = await indexedDB.databases();
        if (!list.some((info) => info && info.name === name)) return null;
      }
      const oldDb = await new Promise((resolve) => {
        let req;
        try { req = indexedDB.open(name, 1); }
        catch (e) { resolve(null); return; }
        let created = false;
        req.onupgradeneeded = () => {
          created = true;
          try { req.transaction.abort(); } catch (e) { /* ignore */ }
        };
        req.onsuccess = () => {
          if (created) {
            req.result.close();
            resolve(null);
            return;
          }
          resolve(req.result);
        };
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      });
      if (!oldDb) return null;
      try {
        const hasNotes = oldDb.objectStoreNames.contains("notes");
        const hasLabels = oldDb.objectStoreNames.contains("labels");
        const hasMeta = oldDb.objectStoreNames.contains("meta");
        if (!hasNotes && !hasLabels) return null;
        const readAll = (storeName) => new Promise((resolve) => {
          try {
            const tx = oldDb.transaction([storeName], "readonly");
            const r = tx.objectStore(storeName).getAll();
            r.onsuccess = () => resolve(Array.isArray(r.result) ? r.result : []);
            r.onerror = () => resolve([]);
          } catch (e) { resolve([]); }
        });
        const readMeta = (key) => new Promise((resolve) => {
          try {
            const tx = oldDb.transaction(["meta"], "readonly");
            const r = tx.objectStore("meta").get(key);
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => resolve(undefined);
          } catch (e) { resolve(undefined); }
        });
        const notes = hasNotes ? await readAll("notes") : [];
        const labels = hasLabels ? await readAll("labels") : [];
        const nextId = hasMeta ? await readMeta("nextId") : undefined;
        const view = hasMeta ? await readMeta("view") : undefined;
        return { notes, labels, nextId, view };
      } finally {
        oldDb.close();
      }
    } catch (e) {
      return null;
    }
  },

  async migrateLegacy() {
    try {
      if (await this.getMeta("migratedLegacy")) return false;
      const existingNotes = await this.getAll("notes");
      const existingLabels = await this.getAll("labels");
      if (existingNotes.length || existingLabels.length) {
        await this.setMeta("migratedLegacy", true);
        return false;
      }
      const legacy = await this._readLegacy(LEGACY_DB_NAME);
      if (legacy && (legacy.notes.length || legacy.labels.length)) {
        await this.tx(["notes", "labels", "meta"], "readwrite", (ns, ls, ms) => {
          for (const n of legacy.notes) ns.put(n);
          for (const l of legacy.labels) ls.put(l);
          if (Number.isSafeInteger(legacy.nextId) && legacy.nextId > 0) ms.put(legacy.nextId, "nextId");
          if (legacy.view && typeof legacy.view === "object") ms.put(legacy.view, "view");
          ms.put(true, "migratedLegacy");
        });
        return true;
      }
      await this.setMeta("migratedLegacy", true);
      return false;
    } catch (e) {
      return false;
    }
  },

  async tx(stores, mode, fn) {
    const d = await this.open();
    return new Promise((resolve, reject) => {
      let t;
      try { t = d.transaction(stores, mode); }
      catch (e) { reject(e); return; }
      let ret;
      try { ret = fn(...stores.map((s) => t.objectStore(s))); }
      catch (e) {
        try { t.abort(); } catch (err) { /* already aborting */ }
        reject(e);
        return;
      }
      const requested = ret && typeof ret === "object" && "onsuccess" in ret;
      let value;
      if (requested) {
        ret.onsuccess = () => { value = ret.result; };
        ret.onerror = () => reject(ret.error);
      } else {
        value = ret;
      }
      t.oncomplete = () => resolve(value);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("transaction aborted"));
    });
  },
  getAll(store) { return this.tx([store], "readonly", (s) => s.getAll()); },
  put(store, val) { return this.tx([store], "readwrite", (s) => s.put(val)); },
  del(store, key) { return this.tx([store], "readwrite", (s) => s.delete(key)); },
  clearAll() {
    return this.tx(["notes", "labels", "meta"], "readwrite", (n, l, m) => {
      n.clear(); l.clear(); m.clear();
    });
  },
  getMeta(key) { return this.tx(["meta"], "readonly", (m) => m.get(key)); },
  setMeta(key, val) { return this.tx(["meta"], "readwrite", (m) => m.put(val, key)); },
  setMetaSafe(key, val) { return this.setMeta(key, val).catch(() => {}); },
};
