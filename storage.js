/* GrainLedger - storage.js
 * Utilities, localStorage data layer (structured data) and IndexedDB file store (attachments). */
(function () {
  'use strict';
  const GL = (window.GL = window.GL || {});
  GL.pages = GL.pages || {};
  GL.VERSION = 1;

  /* ---------------- utilities ---------------- */
  const U = (GL.util = {});
  U.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  U.r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  U.clone = (o) => JSON.parse(JSON.stringify(o));
  U.uid = (p) => (p || 'X') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nf2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nfv = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  U.money = (n) => { n = U.num(n); return (n < 0 ? '-' : '') + '₹' + nf2.format(Math.abs(n)); };
  U.moneyPlain = (n) => nf2.format(U.num(n));
  U.n = (n) => nfv.format(U.num(n));
  U.ymd = (d) => { const p = (x) => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  U.today = () => U.ymd(new Date());
  U.addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return U.ymd(d); };
  U.fmtDate = (s) => {
    if (!s) return '';
    const d = new Date(s + 'T00:00:00');
    return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  U.fmtTs = (ts) => new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  U.range = (key) => {
    const t = U.today();
    if (key === 'today') return { from: t, to: t };
    if (key === 'yesterday') { const y = U.addDays(t, -1); return { from: y, to: y }; }
    if (key === 'week') {
      const d = new Date(t + 'T00:00:00');
      const back = (d.getDay() + 6) % 7; // Monday start
      return { from: U.addDays(t, -back), to: t };
    }
    if (key === 'month') return { from: t.slice(0, 8) + '01', to: t };
    return { from: '', to: '' };
  };
  U.norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  U.normTruck = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  U.cleanTruck = (s) => String(s || '').toUpperCase().trim().replace(/\s+/g, ' ');
  U.isGstin = (s) => /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(String(s || '').toUpperCase());
  U.isMobile = (s) => /^[+]?[\d\s-]{10,15}$/.test(String(s || '').trim());
  U.isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());
  U.STATES = [
    ['01', 'Jammu & Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'], ['06', 'Haryana'],
    ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'], ['12', 'Arunachal Pradesh'],
    ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'],
    ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra & Nagar Haveli and Daman & Diu'],
    ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'],
    ['35', 'Andaman & Nicobar Islands'], ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh']
  ];

  /* ---------------- localStorage data layer ---------------- */
  const PFX = 'gl:';
  const defaultGrains = () =>
    [['Maize', '1005'], ['Wheat', '1001'], ['Soybean', '1201'], ['Mustard', '1207'], ['Rice', '1006'], ['Paddy', '1006'], ['Gram', '0713'], ['Lentils', '0713'], ['Other', '']]
      .map(([name, hsn], i) => ({ id: 'G' + (i + 1), name, hsn, gstRate: 0, qualities: ['FAQ', 'Premium', 'Medium', 'Low'] }));
  const DEFAULTS = {
    company: () => null,
    settings: () => ({ gstEnabled: true, backupReminderDays: 7, lastBackup: null, invoiceNote: '', pageSize: 25, expenseCategories: ['Godown rent', 'Salary and wages', 'Electricity', 'Office expenses', 'Fuel and vehicle', 'Repairs and maintenance', 'Insurance', 'Bank charges and interest', 'Licence and fees', 'Telephone and internet', 'Other'] }),
    accounts: () => [{ id: 'AC_CASH', name: 'Cash in hand', type: 'cash', opening: 0 }, { id: 'AC_BANK', name: 'Bank account', type: 'bank', opening: 0 }],
    vouchers: () => [],
    returns: () => [],
    grains: defaultGrains,
    godowns: () => [],
    parties: () => [],
    trucks: () => [],
    transactions: () => [],
    ledger: () => [],
    documents: () => [],
    history: () => [],
    counters: () => ({}),
    meta: () => ({ seq: 0 })
  };
  const KEYS = Object.keys(DEFAULTS);
  const cache = {}, raw = {}, revs = {};
  GL.corrupted = [];

  function parseKey(k, text) {
    const v = JSON.parse(text);
    const d = DEFAULTS[k]();
    if (Array.isArray(d)) {
      if (!Array.isArray(v)) throw new Error('Expected a list for ' + k);
      return v.filter((x) => x && typeof x === 'object');
    }
    if (d === null) { if (v !== null && typeof v !== 'object') throw new Error('Bad company'); return v; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Expected an object for ' + k);
    return Object.assign(d, v);
  }
  function load(k) {
    let text = null;
    try { text = localStorage.getItem(PFX + k); } catch (e) { /* storage blocked */ }
    raw[k] = text;
    if (text == null) return DEFAULTS[k]();
    try { return parseKey(k, text); } catch (e) {
      GL.corrupted.push(k);
      try { localStorage.setItem(PFX + 'corrupt:' + k + ':' + Date.now(), text); } catch (_) { /* ignore */ }
      raw[k] = null;
      return DEFAULTS[k]();
    }
  }

  const db = (GL.db = {});
  db.KEYS = KEYS;
  db.get = (k) => { if (!(k in cache)) cache[k] = load(k); return cache[k]; };
  db.set = (k, v) => { cache[k] = v; };
  db.rev = (k) => revs[k] || 0;
  db.nextSeq = () => { const m = db.get('meta'); m.seq = (m.seq || 0) + 1; return m.seq; };
  db.available = () => { try { localStorage.setItem(PFX + 'probe', '1'); localStorage.removeItem(PFX + 'probe'); return true; } catch (e) { return false; } };
  db.lastSaved = null;

  /** Write several keys together; if any write fails, restore the previous state of all of them. */
  db.commit = (keys) => {
    const written = [];
    try {
      keys.forEach((k) => {
        const text = JSON.stringify(db.get(k));
        localStorage.setItem(PFX + k, text);
        written.push([k, text]);
      });
    } catch (e) {
      console.error('GrainLedger save failed', e);
      written.forEach(([k]) => {
        try { if (raw[k] == null) localStorage.removeItem(PFX + k); else localStorage.setItem(PFX + k, raw[k]); } catch (_) { /* ignore */ }
      });
      keys.forEach((k) => {
        try { cache[k] = raw[k] == null ? DEFAULTS[k]() : parseKey(k, raw[k]); } catch (_) { cache[k] = DEFAULTS[k](); }
        revs[k] = (revs[k] || 0) + 1;
      });
      return false;
    }
    written.forEach(([k, t]) => { raw[k] = t; revs[k] = (revs[k] || 0) + 1; });
    db.lastSaved = Date.now();
    document.dispatchEvent(new CustomEvent('gl:saved'));
    return true;
  };
  /** Rates used to be stored per quintal. They are now per kg. Converts old data once (amounts do not change). */
  db.migrate = () => {
    const m = db.get('meta');
    if (m.rateUnit === 'kg') return false;
    const f = (x) => (x === undefined || x === '' || x === null || !isFinite(Number(x)) ? x : Math.round(Number(x) / 100 * 10000) / 10000);
    db.get('transactions').forEach((t) => { if (t.rate !== undefined) t.rate = f(t.rate); if (t.sellRate !== undefined) t.sellRate = f(t.sellRate); });
    db.get('returns').forEach((r) => { if (r.rate !== undefined) r.rate = f(r.rate); });
    db.get('ledger').forEach((e) => { if (e.type === 'ADJUST' && e.rate !== undefined) e.rate = f(e.rate); });
    db.get('documents').forEach((d) => { ((d.model && d.model.lines) || []).forEach((l) => { l.rate = f(l.rate); delete l.qtl; }); });
    m.rateUnit = 'kg';
    return true;
  };
  if (db.migrate()) db.commit(['meta', 'transactions', 'returns', 'ledger', 'documents']);
  db.exportAll = () => { const o = {}; KEYS.forEach((k) => { o[k] = db.get(k); }); return o; };
  db.replaceAll = (data) => {
    KEYS.forEach((k) => {
      let v = data[k];
      if (v === undefined) v = DEFAULTS[k]();
      const d = DEFAULTS[k]();
      if (d && !Array.isArray(d) && typeof d === 'object') v = Object.assign(d, v || {});
      cache[k] = v;
    });
    db.migrate();
    return db.commit(KEYS);
  };
  db.corruptCopies = () => {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.indexOf(PFX + 'corrupt:') === 0) out.push(key);
      }
    } catch (e) { /* ignore */ }
    return out;
  };

  /* ---------------- lookups ---------------- */
  const by = (k, id) => db.get(k).find((x) => x.id === id);
  GL.by = by;
  GL.name = {
    grain: (id) => { const g = by('grains', id); return g ? g.name : '(deleted grain)'; },
    godown: (id) => { const g = by('godowns', id); return g ? g.name : '(deleted godown)'; },
    party: (id) => { const p = by('parties', id); return p ? p.name : '—'; }
  };

  /* ---------------- transaction ids ---------------- */
  GL.ids = {
    prefix: { INWARD: 'IN', OUTWARD: 'OUT', DIRECT: 'DT' },
    peek(type, date) {
      const year = String(date || U.today()).slice(0, 4);
      const p = GL.ids.prefix[type];
      const ck = p + '-' + year;
      const counters = db.get('counters');
      const used = new Set(db.get('transactions').map((t) => t.id));
      let n = (counters[ck] || 0) + 1;
      let id;
      do { id = p + '-' + year + '-' + String(n).padStart(4, '0'); n++; } while (used.has(id));
      return { id, n: n - 1, ck };
    },
    counted(info) { db.get('counters')[info.ck] = info.n; }
  };

  /** Generic id generator for vouchers and returns: PREFIX-YYYY-0001, never repeats. */
  GL.ids.gen = (prefix, date, usedList) => {
    const year = String(date || U.today()).slice(0, 4);
    const ck = prefix + '-' + year;
    const used = new Set(usedList.map((x) => x.id));
    let n = (db.get('counters')[ck] || 0) + 1, id;
    do { id = prefix + '-' + year + '-' + String(n).padStart(4, '0'); n++; } while (used.has(id));
    return { id, n: n - 1, ck };
  };

  /* ---------------- IndexedDB attachments ---------------- */
  const F = (GL.files = {});
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB is not available in this browser.'));
      const r = indexedDB.open('grainledger', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        const s = d.createObjectStore('files', { keyPath: 'id' });
        s.createIndex('txnId', 'txnId');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { dbp = null; rej(r.error); };
    });
    return dbp;
  }
  function run(mode, fn) {
    return open().then((d) => new Promise((res, rej) => {
      const t = d.transaction('files', mode);
      let result;
      try { result = fn(t.objectStore('files')); } catch (e) { rej(e); return; }
      t.oncomplete = () => res(result && typeof result === 'object' && 'result' in result ? result.result : result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Transaction aborted'));
    }));
  }
  F.put = (rec) => run('readwrite', (s) => s.put(rec));
  F.get = (id) => run('readonly', (s) => s.get(id));
  F.byTxn = (txnId) => run('readonly', (s) => s.index('txnId').getAll(txnId));
  F.all = () => run('readonly', (s) => s.getAll());
  F.remove = (id) => run('readwrite', (s) => s.delete(id));
  F.clear = () => run('readwrite', (s) => s.clear());
  F.removeByTxn = (txnId) => run('readwrite', (s) => {
    const r = s.index('txnId').openKeyCursor(IDBKeyRange.only(txnId));
    r.onsuccess = () => { const c = r.result; if (c) { s.delete(c.primaryKey); c.continue(); } };
    return r;
  });
  F.counts = () => run('readonly', (s) => {
    const out = {};
    const r = s.index('txnId').openKeyCursor();
    r.onsuccess = () => { const c = r.result; if (c) { out[c.key] = (out[c.key] || 0) + 1; c.continue(); } };
    return { result: out };
  }).catch(() => ({}));

  const ALLOWED = ['image/jpeg', 'image/png', 'application/pdf'];
  function fileType(file) {
    if (file.type) return file.type;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' }[ext] || '';
  }
  function shrink(file, type, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let w = img.naturalWidth, h = img.naturalHeight;
        const k = Math.min(1, maxSide / Math.max(w, h));
        w = Math.round(w * k); h = Math.round(h * k);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        if (type !== 'image/png') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
        ctx.drawImage(img, 0, 0, w, h);
        c.toBlob((b) => (b ? resolve({ blob: b, w, h }) : reject(new Error('Could not process the image.'))), type, quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image format is not supported. Please use JPG, PNG or PDF.')); };
      img.src = url;
    });
  }
  F.shrink = shrink;
  /** Validate a picked file (JPG, JPEG, PNG, PDF) and downscale large photos. */
  F.prepare = async (file) => {
    let type = fileType(file);
    if (type !== 'application/pdf' && !type.startsWith('image/')) throw new Error('Only JPG, JPEG, PNG and PDF files are allowed.');
    if (file.size > 25 * 1024 * 1024) throw new Error('File is larger than 25 MB.');
    if (type === 'application/pdf') return { blob: file, type, name: file.name };
    const outType = type === 'image/png' ? 'image/png' : 'image/jpeg';
    try {
      const r = await shrink(file, outType, 1800, 0.85);
      const keep = r.blob.size < file.size || !ALLOWED.includes(type) ? r.blob : file;
      const ext = outType === 'image/png' ? '.png' : '.jpg';
      const name = ALLOWED.includes(type) ? file.name : file.name.replace(/\.[^.]+$/, '') + ext;
      return { blob: keep, type: keep.type || outType, name };
    } catch (e) {
      if (ALLOWED.includes(type)) return { blob: file, type, name: file.name };
      throw e;
    }
  };
})();
