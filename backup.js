/* GrainLedger - backup.js : JSON backup, validated restore, reminders, full export */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui, F = GL.files;
  const BK = (GL.backup = {});
  const APP = 'GrainLedger';

  const blobToDataUrl = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
  const dataUrlToBlob = (u) => { const m = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(u); if (!m) throw new Error('bad data'); const bin = atob(decodeURIComponent(m[3])); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m[1] || 'application/octet-stream' }); };

  BK.build = async (withFiles) => {
    const out = { app: APP, version: GL.VERSION, exportedAt: new Date().toISOString(), data: db.exportAll(), files: [] };
    if (withFiles) {
      const recs = await F.all();
      for (const r of recs) out.files.push({ id: r.id, txnId: r.txnId, kind: r.kind, name: r.name, type: r.type, size: r.size, addedAt: r.addedAt, data: await blobToDataUrl(r.blob) });
    }
    return out;
  };

  BK.download = async (withFiles) => {
    let obj;
    try { obj = await BK.build(withFiles); } catch (e) { ui.toast('Could not read attachments: ' + e.message + '. Exporting data without attachments.', 'err'); obj = await BK.build(false); withFiles = false; }
    const text = JSON.stringify(obj);
    ui.saveText(text, 'GrainLedger_' + (withFiles ? 'complete' : 'data') + '_backup_' + U.today() + '.json', 'application/json');
    const s = db.get('settings'); s.lastBackup = Date.now(); db.commit(['settings']);
    ui.toast('Backup downloaded (' + ui.fileSize(text.length) + ')');
    document.dispatchEvent(new CustomEvent('gl:backup'));
  };

  const A_TYPES = ['PAY_IN', 'PAY_OUT', 'EXPENSE', 'TRANSFER', 'IN_OTHER', 'OUT_OTHER'];
  /* ---------- validation ---------- */
  BK.validate = (obj) => {
    const errors = [], warnings = [];
    if (!obj || typeof obj !== 'object') return { ok: false, errors: ['This file is not a GrainLedger backup.'], warnings };
    if (obj.app !== APP) errors.push('This file was not created by GrainLedger.');
    if (!obj.data || typeof obj.data !== 'object') errors.push('The backup has no data section.');
    if (errors.length) return { ok: false, errors, warnings };
    if (Number(obj.version) > GL.VERSION) warnings.push('This backup was made by a newer version of GrainLedger. Some data may not be understood.');
    const d = obj.data;
    const lists = ['grains', 'godowns', 'parties', 'trucks', 'transactions', 'ledger', 'documents', 'history', 'accounts', 'vouchers', 'returns'];
    lists.forEach((k) => { if (d[k] !== undefined && !Array.isArray(d[k])) errors.push('"' + k + '" must be a list.'); });
    if (d.company != null && typeof d.company !== 'object') errors.push('"company" is not valid.');
    ['settings', 'counters', 'meta'].forEach((k) => { if (d[k] !== undefined && (typeof d[k] !== 'object' || Array.isArray(d[k]) || d[k] === null)) errors.push('"' + k + '" is not valid.'); });
    if (errors.length) return { ok: false, errors, warnings };
    const ids = new Set();
    (d.transactions || []).forEach((t, i) => {
      const n = 'Transaction ' + (i + 1) + (t && t.id ? ' (' + t.id + ')' : '');
      if (!t || typeof t !== 'object') { errors.push(n + ' is not valid.'); return; }
      if (!t.id || typeof t.id !== 'string') errors.push(n + ' has no ID.');
      else if (ids.has(t.id)) errors.push('Duplicate transaction ID ' + t.id + '.');
      else ids.add(t.id);
      if (!['INWARD', 'OUTWARD', 'DIRECT'].includes(t.type)) errors.push(n + ' has an unknown category.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(t.date || ''))) errors.push(n + ' has an invalid date.');
      ['net', 'bags', 'rate'].forEach((f) => { if (t[f] !== undefined && !isFinite(Number(t[f]))) errors.push(n + ' has an invalid ' + f + '.'); });
      if (t.type === 'DIRECT' ? !isFinite(Number(t.purchaseAmount)) || !isFinite(Number(t.salesAmount)) : !isFinite(Number(t.amount))) errors.push(n + ' has an invalid amount.');
    });
    (d.ledger || []).forEach((e, i) => {
      if (!e || !e.ref || !e.grainId || !e.godownId || !isFinite(Number(e.kg)) || !isFinite(Number(e.bags)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.date || ''))) errors.push('Stock ledger entry ' + (i + 1) + ' is not valid.');
    });
    const dre = /^\d{4}-\d{2}-\d{2}$/;
    (d.vouchers || []).forEach((v, i) => { if (!v || !v.id || !A_TYPES.includes(v.type) || !isFinite(Number(v.amount)) || !dre.test(String(v.date || ''))) errors.push('Payment/expense entry ' + (i + 1) + ' is not valid.'); });
    (d.returns || []).forEach((r, i) => { if (!r || !r.id || !['SALE_RETURN', 'PURCHASE_RETURN'].includes(r.kind) || !isFinite(Number(r.kg)) || !isFinite(Number(r.amount)) || !dre.test(String(r.date || ''))) errors.push('Return ' + (i + 1) + ' is not valid.'); });
    (d.accounts || []).forEach((a, i) => { if (!a || !a.id || !a.name || !isFinite(Number(a.opening || 0))) errors.push('Cash/bank account ' + (i + 1) + ' is not valid.'); });
    if (errors.length) return { ok: false, errors: errors.slice(0, 12), warnings };
    // references and stock integrity
    const g = new Set((d.grains || []).map((x) => x.id)), gd = new Set((d.godowns || []).map((x) => x.id));
    const missing = (d.ledger || []).filter((e) => !g.has(e.grainId) || !gd.has(e.godownId)).length;
    if (missing) warnings.push(missing + ' stock entries refer to a grain or godown that is not in the backup.');
    const txIds = new Set((d.transactions || []).map((t) => t.id));
    const orphan = (d.ledger || []).filter((e) => /^(IN|OUT)-/.test(e.ref) && !txIds.has(e.ref)).length;
    if (orphan) warnings.push(orphan + ' stock entries do not belong to any transaction.');
    const chk = GL.inv.replay(d.ledger || []);
    if (chk.violation) warnings.push('The stock ledger goes below zero for one item (' + GL.name.grain(chk.violation.entry.grainId) + '). Review the stock after restoring.');
    return { ok: true, errors, warnings };
  };

  BK.restore = async (obj) => {
    const v = BK.validate(obj);
    if (!v.ok) throw new Error(v.errors.join('\n'));
    // keep a safety copy of the current data so the restore can be undone
    const safety = { ts: Date.now(), data: db.exportAll() };
    try { localStorage.setItem('gl:before-restore', JSON.stringify(safety)); } catch (e) { /* too big; skip */ }
    const d = Object.assign({}, obj.data);
    if (!d.grains || !d.grains.length) delete d.grains;
    if (!db.replaceAll(d)) { throw new Error('Could not store the backup: the browser storage is full or blocked. Nothing was changed.'); }
    let restored = 0;
    if (Array.isArray(obj.files) && obj.files.length) {
      try { await F.clear(); } catch (e) { /* ignore */ }
      for (const f of obj.files) {
        try {
          if (!f || !f.id || !f.txnId || typeof f.data !== 'string') continue;
          await F.put({ id: f.id, txnId: f.txnId, kind: f.kind || 'other', name: f.name || 'file', type: f.type || 'application/octet-stream', size: f.size || 0, addedAt: f.addedAt || Date.now(), blob: dataUrlToBlob(f.data) });
          restored++;
        } catch (e) { /* skip an unreadable attachment */ }
      }
    }
    return { files: restored, expected: (obj.files || []).length, warnings: v.warnings };
  };

  BK.readFile = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { try { resolve(JSON.parse(r.result)); } catch (e) { reject(new Error('This file could not be read. It is not valid JSON.')); } };
    r.onerror = () => reject(new Error('The file could not be opened.'));
    r.readAsText(file);
  });

  /* ---------- reminder ---------- */
  BK.daysSince = () => { const s = db.get('settings'); return s.lastBackup ? Math.floor((Date.now() - s.lastBackup) / 86400000) : null; };
  BK.due = () => {
    const s = db.get('settings');
    if (!db.get('transactions').length) return false;
    const days = U.num(s.backupReminderDays);
    if (!days) return false;
    const d = BK.daysSince();
    return d === null || d >= days;
  };
  BK.banner = () => {
    if (!BK.due()) return '';
    const d = BK.daysSince();
    return '<div class="banner warn" id="bkBanner"><span>' + (d === null ? 'You have not downloaded a backup yet.' : 'Your last backup was ' + d + ' day' + (d === 1 ? '' : 's') + ' ago.') + ' Your data is stored only in this browser.</span><span class="banner-actions"><button class="btn btn-sm btn-primary" data-bk="now">Download backup</button><button class="btn btn-sm btn-ghost" data-bk="later">Remind me tomorrow</button></span></div>';
  };

  /* ---------- UI section for Company Settings ---------- */
  BK.section = (el) => {
    const s = db.get('settings');
    const last = s.lastBackup ? U.fmtTs(s.lastBackup) : 'Never';
    el.innerHTML = '<div class="card"><h2>Backup and restore</h2><div class="banner info">Your data is stored only in this browser on this device. It does not sync to other devices. Download a backup regularly, and before clearing browser data.</div>' +
      '<p>Last backup: <strong>' + esc(last) + '</strong></p>' +
      '<div class="export-bar"><button class="btn btn-primary" id="bkFull">Download complete backup (with photos)</button><button class="btn btn-ghost" id="bkData">Download data only</button><label class="btn btn-ghost">Restore from backup file<input type="file" id="bkFile" accept=".json,application/json" hidden></label></div>' +
      '<p class="muted small">The complete backup includes kata slips and bills. It can be large if you have many photos. Restoring replaces all data in this browser; a safety copy of the current data is kept automatically.</p>' +
      ui.fld('bkDays', 'Backup reminder', '<select id="bkDays">' + ui.opts([['0', 'Never'], ['1', 'Every day'], ['3', 'Every 3 days'], ['7', 'Every week'], ['15', 'Every 15 days'], ['30', 'Every month']], String(s.backupReminderDays)) + '</select>', { cls: 'narrow' }) +
      '<div id="bkStatus"></div></div>';
    const status = (html) => { el.querySelector('#bkStatus').innerHTML = html; };
    el.querySelector('#bkFull').onclick = () => BK.download(true).then(() => BK.section(el));
    el.querySelector('#bkData').onclick = () => BK.download(false).then(() => BK.section(el));
    el.querySelector('#bkDays').onchange = (e) => { db.get('settings').backupReminderDays = parseInt(e.target.value, 10); db.commit(['settings']); ui.toast('Reminder updated'); };
    el.querySelector('#bkFile').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      let obj;
      try { obj = await BK.readFile(f); } catch (err) { status('<div class="banner err">' + esc(err.message) + '</div>'); return; }
      const v = BK.validate(obj);
      if (!v.ok) { status('<div class="banner err"><strong>This backup cannot be restored.</strong><ul>' + v.errors.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>Your current data was not changed.</div>'); return; }
      const d = obj.data;
      const ok = await ui.confirm({
        title: 'Restore this backup?',
        html: 'The backup contains <strong>' + (d.transactions || []).length + '</strong> transactions, <strong>' + (d.parties || []).length + '</strong> parties and <strong>' + (obj.files || []).length + '</strong> attachments (saved ' + esc(obj.exportedAt ? U.fmtTs(obj.exportedAt) : 'on an unknown date') + ').<br><br><strong>All current data in this browser will be replaced.</strong>' + (v.warnings.length ? '<ul>' + v.warnings.map((w) => '<li>' + esc(w) + '</li>').join('') + '</ul>' : ''),
        okText: 'Replace my data', danger: true
      });
      if (!ok) return;
      try {
        const r = await BK.restore(obj);
        status('<div class="banner ok">Backup restored. ' + (r.expected ? r.files + ' of ' + r.expected + ' attachments restored.' : '') + '</div>');
        ui.toast('Backup restored'); setTimeout(() => location.reload(), 900);
      } catch (err) { status('<div class="banner err">' + esc(err.message) + '</div>'); }
    };
  };
})();
