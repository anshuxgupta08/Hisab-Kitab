/* GrainLedger - app.js : router, shell, company setup, dashboard, settings */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;

  const NAV = [
    ['home', 'Home', 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10'],
    ['dashboard', 'Dashboard', 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z'],
    ['transactions', 'All Transactions', 'M4 6h16M4 12h16M4 18h10'],
    ['inward', 'Inward', 'M12 4v12m0 0l-5-5m5 5l5-5M5 20h14'],
    ['outward', 'Outward', 'M12 20V8m0 0l-5 5m5-5l5 5M5 4h14'],
    ['direct', 'Direct Trade', 'M4 8h13l-3-3m3 3l-3 3M20 16H7l3-3m-3 3l3 3'],
    ['inventory', 'Inventory', 'M3 7l9-4 9 4-9 4-9-4zm0 5l9 4 9-4M3 17l9 4 9-4'],
    ['godowns', 'Godowns', 'M3 21V10l9-6 9 6v11M9 21v-7h6v7'],
    ['parties', 'Parties', 'M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21c0-4 3.6-6 8-6s8 2 8 6'],
    ['transport', 'Transport', 'M2 6h12v9H2zM14 9h4l4 3v3h-8M6 18a2 2 0 100 .01M18 18a2 2 0 100 .01'],
    ['payments', 'Payments & Balances', 'M3 7h18v10H3zM3 11h18M7 15h3', 'Accounts'],
    ['cashbook', 'Cash & Bank', 'M4 9l8-5 8 5M5 9v9M9 9v9M15 9v9M19 9v9M3 20h18'],
    ['expenses', 'Expenses', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'],
    ['returns', 'Returns', 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3'],
    ['finance', 'Profit & Loss', 'M4 20V10m6 10V4m6 16v-7m4 7H2'],
    ['reports', 'Bills & Reports', 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7'],
    ['settings', 'Company Settings', 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 00-2-1.2L14 3h-4l-.6 2.7a7 7 0 00-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 002 1.2L10 21h4l.6-2.7a7 7 0 002-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z']
  ];
  const icon = (d) => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  const MOBILE_TABS = ['home', 'inward', 'outward', 'direct', 'payments'];
  GL.nav = { NAV, icon };

  /* ---------------- router ---------------- */
  function parseHash() {
    const h = (location.hash || '#/home').replace(/^#\/?/, '');
    const [path, qs] = h.split('?');
    const params = {};
    new URLSearchParams(qs || '').forEach((v, k) => { params[k] = v; });
    return { page: path || 'home', params };
  }
  function shell() {
    const co = db.get('company');
    const root = document.getElementById('app');
    root.innerHTML =
      '<div class="main"><header class="topbar"><a class="home-btn" id="homeBtn" href="#/home" aria-label="Go to Home"><span class="brand-mark">G</span><span class="home-txt"><strong>GrainLedger</strong><small id="brandCo"></small></span></a><div class="top-title" id="topTitle"></div><div class="top-right"><span class="save-state" id="saveState"></span>' +
      '<div class="quick"><a class="btn btn-sm btn-primary" href="#/inward?new=1">+ Inward</a><a class="btn btn-sm btn-primary" href="#/outward?new=1">+ Outward</a><a class="btn btn-sm btn-primary" href="#/direct?new=1">+ Direct</a></div></div></header>' +
      '<div id="banners"></div><main id="view" class="view" tabindex="-1"></main></div>';
    root.querySelector('#brandCo').textContent = co ? co.name : '';
    drawBanners();
  }
  function drawBanners() {
    const el = document.getElementById('banners');
    if (!el) return;
    let h = '';
    if (GL.corrupted.length) h += '<div class="banner err"><span><strong>Some saved data could not be read</strong> (' + esc(GL.corrupted.join(', ')) + '). A copy of the damaged data was kept and the app started with empty values for it. Restore your latest backup from Company Settings.</span></div>';
    if (!db.available()) h += '<div class="banner err"><span><strong>Browser storage is blocked.</strong> Nothing you enter will be saved. Open GrainLedger in a normal (not private) window and allow site data.</span></div>';
    const sess = sessionStorageSafe('gl:snooze');
    if (GL.backup.due() && !(sess && Date.now() < Number(sess))) h += GL.backup.banner();
    el.innerHTML = h;
    el.onclick = (e) => {
      const b = e.target.closest('[data-bk]');
      if (!b) return;
      if (b.dataset.bk === 'now') GL.backup.download(true).then(drawBanners);
      else { try { sessionStorage.setItem('gl:snooze', String(Date.now() + 86400000)); } catch (x) { /* ignore */ } drawBanners(); }
    };
  }
  function sessionStorageSafe(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

  let current = null;
  function route() {
    if (!db.get('company')) { renderSetup(); return; }
    if (!document.getElementById('view')) shell();
    const { page, params } = parseHash();
    const key = GL.pages[page] ? page : 'home';
    current = key;
    const navKey = key === 'ledger' ? 'parties' : key;
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navKey));
    const nav = key === 'ledger' ? [0, 'Party Ledger'] : NAV.find((n) => n[0] === key);
    document.getElementById('topTitle').textContent = key === 'home' ? '' : (nav ? nav[1] : '');
    document.body.classList.toggle('on-home', key === 'home');
    document.title = (nav && key !== 'home' ? nav[1] + ' · ' : '') + 'GrainLedger';
    const view = document.getElementById('view');
    view.innerHTML = '';
    try { GL.pages[key](view, params); }
    catch (e) { console.error(e); view.innerHTML = '<div class="card"><h2>Something went wrong on this page</h2><p class="muted">' + esc(e.message) + '</p><p><a class="btn btn-primary" href="#/home">Back to Home</a></p></div>'; }
    window.scrollTo(0, 0);
    drawBanners();
  }
  window.addEventListener('hashchange', route);
  document.addEventListener('gl:saved', () => { const s = document.getElementById('saveState'); if (s) { s.textContent = 'Saved ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } });
  document.addEventListener('gl:backup', drawBanners);
  document.addEventListener('gl:changed', () => { const el = document.getElementById('view'); if (el && current === 'dashboard') GL.pages.dashboard(el, {}); });

  /* ---------------- company form (setup + settings) ---------------- */
  function companyForm(co, first) {
    co = co || {};
    return '<form id="coForm" class="form-grid" novalidate>' +
      ui.fld('c_name', 'Company name', '<input id="c_name" value="' + esc(co.name) + '" autocomplete="organization">', { req: 1 }) +
      ui.fld('c_owner', 'Owner name', '<input id="c_owner" value="' + esc(co.owner) + '" autocomplete="name">', { req: 1 }) +
      ui.fld('c_addr', 'Company address', '<textarea id="c_addr" rows="2">' + esc(co.address) + '</textarea>', { req: 1, cls: 'span2' }) +
      ui.fld('c_mobile', 'Mobile number', '<input id="c_mobile" type="tel" inputmode="tel" value="' + esc(co.mobile) + '" autocomplete="tel">', { req: 1 }) +
      ui.fld('c_email', 'Email', '<input id="c_email" type="email" value="' + esc(co.email) + '" autocomplete="email">') +
      ui.fld('c_gstin', 'GSTIN', '<input id="c_gstin" maxlength="15" style="text-transform:uppercase" value="' + esc(co.gstin) + '" placeholder="15 characters">', { hint: 'Leave blank if not registered.' }) +
      ui.fld('c_state', 'State', '<select id="c_state">' + ui.opts(U.STATES.map((s) => [s[1], s[1]]), co.state, 'Select state') + '</select>', { req: 1 }) +
      '<div class="field span2"><label>Company logo</label><div class="logo-row"><div class="logo-box" id="logoBox">' + (co.logo ? '<img src="' + esc(co.logo) + '" alt="Logo">' : '<span class="muted small">No logo</span>') + '</div><div><label class="btn btn-sm btn-ghost">Choose logo<input type="file" id="c_logo" accept=".jpg,.jpeg,.png,image/jpeg,image/png" hidden></label> <button type="button" class="btn btn-sm btn-ghost" id="logoClear">Remove</button><div class="hint">JPG or PNG. It is resized and appears on invoices.</div></div></div></div>' +
      ui.fld('c_bank', 'Bank details (optional, shown on sales invoices only)', '<textarea id="c_bank" rows="3" placeholder="Bank name&#10;Account number&#10;IFSC">' + esc(co.bank) + '</textarea>', { cls: 'span2' }) +
      '<div class="form-error span2" id="coErr" role="alert"></div>' +
      '<div class="span2 form-actions"><button type="submit" class="btn btn-primary btn-lg">' + (first ? 'Save and start' : 'Save company details') + '</button></div></form>';
  }
  function bindCompanyForm(root, first, existing) {
    let logo = existing ? existing.logo : '', lw = existing ? existing.logoW : 0, lh = existing ? existing.logoH : 0;
    const q = (id) => root.querySelector('#' + id);
    q('c_logo').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      if (!/^image\/(jpeg|png)$/.test(f.type) && !/\.(jpe?g|png)$/i.test(f.name)) { ui.toast('Logo must be a JPG or PNG image.', 'err'); return; }
      try {
        const type = /png/i.test(f.type || f.name) ? 'image/png' : 'image/jpeg';
        const r = await GL.files.shrink(f, type, 400, 0.9);
        logo = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(r.blob); });
        lw = r.w; lh = r.h;
        q('logoBox').innerHTML = '<img src="' + logo + '" alt="Logo">';
      } catch (err) { ui.toast(err.message, 'err'); }
    };
    q('logoClear').onclick = () => { logo = ''; lw = lh = 0; q('logoBox').innerHTML = '<span class="muted small">No logo</span>'; };
    q('coForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (id) => q(id).value.trim();
      const err = (m) => { const b = q('coErr'); b.textContent = m; b.style.display = 'block'; b.scrollIntoView({ block: 'center' }); };
      if (!v('c_name')) return err('Enter the company name.');
      if (!v('c_owner')) return err('Enter the owner name.');
      if (!v('c_addr')) return err('Enter the company address.');
      if (!U.isMobile(v('c_mobile'))) return err('Enter a valid mobile number (10 to 15 digits).');
      if (v('c_email') && !U.isEmail(v('c_email'))) return err('Enter a valid email address.');
      if (v('c_gstin') && !U.isGstin(v('c_gstin'))) return err('GSTIN looks incorrect. It has 15 characters, for example 09ABCDE1234F1Z5.');
      if (!v('c_state')) return err('Select the state.');
      const co = { name: v('c_name'), owner: v('c_owner'), address: v('c_addr'), mobile: v('c_mobile'), email: v('c_email'), gstin: v('c_gstin').toUpperCase(), state: v('c_state'), logo, logoW: lw, logoH: lh, bank: v('c_bank') };
      db.set('company', co);
      if (first && !db.get('godowns').length) db.get('godowns').push({ id: U.uid('GD'), name: 'Main Godown', address: co.address, remarks: '' });
      if (!db.commit(first ? ['company', 'godowns'] : ['company'])) { if (!existing) db.set('company', null); return err('Could not save: the browser storage is full or blocked.'); }
      ui.toast('Company details saved');
      if (first) { location.hash = '#/home'; document.getElementById('app').innerHTML = ''; route(); }
      else { const b = document.getElementById('brandCo'); if (b) b.textContent = co.name; }
    });
  }
  function renderSetup() {
    const root = document.getElementById('app');
    root.innerHTML = '<div class="setup"><div class="setup-card"><div class="brand"><span class="brand-mark">G</span><div><div class="brand-name">GrainLedger</div><div class="brand-sub">Grain trading and inventory register</div></div></div><h1>Set up your company</h1><p class="muted">These details appear on your invoices and printed documents. You can change them any time in Company Settings.</p>' +
      '<div class="banner info">Your records are saved only in this browser on this device. They do not sync between devices, so download a backup regularly.</div>' + companyForm(null, true) +
      '<div class="setup-restore"><span class="muted small">Moving from another device?</span> <label class="btn btn-sm btn-ghost">Restore from a backup file<input type="file" id="setupRestore" accept=".json,application/json" hidden></label></div></div></div>';
    bindCompanyForm(root, true, null);
    root.querySelector('#setupRestore').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try {
        const obj = await GL.backup.readFile(f);
        const v = GL.backup.validate(obj);
        if (!v.ok) { ui.alert('This backup cannot be restored', '<ul>' + v.errors.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>'); return; }
        await GL.backup.restore(obj); ui.toast('Backup restored'); setTimeout(() => location.reload(), 600);
      } catch (err) { ui.alert('Restore failed', esc(err.message)); }
    };
  }

  /* ---------------- settings ---------------- */
  GL.pages.settings = (el) => {
    const co = db.get('company');
    el.innerHTML = '<div class="page-head"><div><h1>Company Settings</h1><p class="muted">Company details, grains, tax and data backup.</p></div></div>' +
      '<div class="card"><h2>Company details</h2>' + companyForm(co, false) + '</div><div class="card" id="grainBox"></div><div class="card" id="taxBox"></div><div id="bkBox"></div><div class="card" id="dangerBox"></div>';
    bindCompanyForm(el, false, co);
    drawGrains(el.querySelector('#grainBox'));
    drawTax(el.querySelector('#taxBox'));
    GL.backup.section(el.querySelector('#bkBox'));
    drawDanger(el.querySelector('#dangerBox'));
  };

  function drawGrains(box) {
    const grains = db.get('grains');
    box.innerHTML = '<div class="card-head"><h2>Grains and quality grades</h2><button class="btn btn-sm btn-primary" id="gAdd">Add grain</button></div><p class="muted small">Add your own grains and the quality grades you use. GST rate and HSN code are used when you add GST to an invoice. Confirm the rate that applies to your goods.</p>' +
      '<div class="table-wrap"><table class="t cards-m"><thead><tr><th>Grain</th><th>Quality grades</th><th>HSN</th><th class="num">GST %</th><th></th></tr></thead><tbody>' +
      grains.map((g) => '<tr><td data-label="Grain"><strong>' + esc(g.name) + '</strong></td><td data-label="Grades">' + g.qualities.map((q) => '<span class="chip">' + esc(q) + '</span>').join(' ') + '</td><td data-label="HSN">' + esc(g.hsn || '—') + '</td><td class="num" data-label="GST">' + U.n(g.gstRate) + '</td><td class="row-actions"><button class="btn btn-sm btn-ghost" data-ge="' + esc(g.id) + '">Edit</button><button class="btn btn-sm btn-ghost" data-gd="' + esc(g.id) + '">Delete</button></td></tr>').join('') + '</tbody></table></div>';
    const edit = (id) => {
      const g = id ? GL.by('grains', id) : { name: '', hsn: '', gstRate: 0, qualities: ['FAQ', 'Premium', 'Medium', 'Low'] };
      const h = ui.modal({
        title: id ? 'Edit grain' : 'Add grain',
        body: '<form class="form-grid" novalidate>' + ui.fld('gnName', 'Grain name', '<input id="gnName" value="' + esc(g.name) + '">', { req: 1, cls: 'span2' }) +
          ui.fld('gnQ', 'Quality grades (one per line)', '<textarea id="gnQ" rows="5">' + esc(g.qualities.join('\n')) + '</textarea>', { cls: 'span2' }) +
          ui.fld('gnHsn', 'HSN code', '<input id="gnHsn" value="' + esc(g.hsn) + '">') + ui.fld('gnGst', 'GST rate %', '<input id="gnGst" type="number" min="0" step="any" value="' + esc(g.gstRate) + '">', { hint: 'Enter 0 if no GST applies.' }) + '<div class="form-error span2" id="gnE"></div></form>',
        buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
          label: 'Save', cls: 'btn-primary', onClick: () => {
            const v = (k) => h.body.querySelector('#' + k).value.trim();
            const err = (m) => { h.body.querySelector('#gnE').textContent = m; return false; };
            if (!v('gnName')) return err('Enter the grain name.');
            if (db.get('grains').some((x) => x.id !== id && U.norm(x.name) === U.norm(v('gnName')))) return err('This grain already exists.');
            const gst = U.num(v('gnGst'));
            if (gst < 0 || gst > 100) return err('GST rate must be between 0 and 100.');
            const qs = Array.from(new Set(v('gnQ').split('\n').map((x) => x.trim()).filter(Boolean)));
            const data = { name: v('gnName'), hsn: v('gnHsn'), gstRate: gst, qualities: qs };
            if (id) Object.assign(g, data); else db.get('grains').push(Object.assign({ id: U.uid('G') }, data));
            if (!db.commit(['grains'])) return err('Could not save: browser storage is full or blocked.');
            ui.toast('Grain saved'); drawGrains(box);
          }
        }]
      });
    };
    box.querySelector('#gAdd').onclick = () => edit();
    box.onclick = async (e) => {
      const ed = e.target.closest('[data-ge]'), del = e.target.closest('[data-gd]');
      if (ed) edit(ed.dataset.ge);
      if (del) {
        const id = del.dataset.gd;
        if (db.get('transactions').some((t) => t.grainId === id) || db.get('ledger').some((x) => x.grainId === id)) { ui.alert('Cannot delete', 'This grain is used in transactions. Grains in use cannot be deleted. You can edit its name instead.'); return; }
        if (!(await ui.confirm({ title: 'Delete grain', message: 'Delete ' + GL.name.grain(id) + '?', okText: 'Delete', danger: true }))) return;
        db.set('grains', db.get('grains').filter((x) => x.id !== id)); db.commit(['grains']); ui.toast('Grain deleted'); drawGrains(box);
      }
    };
  }

  function drawTax(box) {
    const s = db.get('settings');
    box.innerHTML = '<h2>Invoices and tax</h2><div class="form-grid">' +
      '<label class="check span2"><input type="checkbox" id="sGst"' + (s.gstEnabled ? ' checked' : '') + '> Suggest GST on sales invoices when the grain has a GST rate above 0</label>' +
      ui.fld('sNote', 'Footer note on invoices', '<input id="sNote" value="' + esc(s.invoiceNote) + '" placeholder="e.g. Goods once sold will not be taken back">', { cls: 'span2' }) +
      ui.fld('sPage', 'Rows per page in tables', '<select id="sPage">' + ui.opts(['10', '25', '50', '100'], String(s.pageSize)) + '</select>') + '</div>' +
      '<p class="muted small">GST treatment differs between grains and between branded or unbranded goods. Set the rate for each grain under Grains and quality grades, and review it on every invoice. The app splits CGST/SGST or IGST by comparing the state codes in the two GSTINs.</p>' +
      '<div class="form-actions"><button class="btn btn-primary" id="sSave">Save invoice settings</button></div>';
    box.querySelector('#sSave').onclick = () => {
      s.gstEnabled = box.querySelector('#sGst').checked; s.invoiceNote = box.querySelector('#sNote').value.trim(); s.pageSize = parseInt(box.querySelector('#sPage').value, 10);
      db.commit(['settings']) ? ui.toast('Settings saved') : ui.toast('Could not save settings', 'err');
    };
  }

  function drawDanger(box) {
    const corrupt = db.corruptCopies();
    box.innerHTML = '<h2>Data tools</h2><p class="muted small">' + db.get('transactions').length + ' transactions · ' + db.get('parties').length + ' parties · ' + db.get('ledger').length + ' stock entries.</p>' +
      '<div class="export-bar"><button class="btn btn-ghost" id="chk">Check stock ledger</button>' + (localStorage.getItem('gl:before-restore') ? '<button class="btn btn-ghost" id="undo">Undo last restore</button>' : '') + '<button class="btn btn-danger" id="wipe">Erase all data</button></div>' +
      (corrupt.length ? '<div class="banner warn">' + corrupt.length + ' damaged data copies are kept for recovery.</div>' : '') + '<div id="chkOut"></div>';
    box.querySelector('#chk').onclick = () => {
      const probs = [];
      const ids = new Set(db.get('transactions').map((t) => t.id));
      const res = GL.inv.replay(db.get('ledger'));
      if (res.violation) probs.push('Stock goes below zero for ' + GL.name.grain(res.violation.entry.grainId) + ' on ' + U.fmtDate(res.violation.entry.date) + '.');
      db.get('transactions').forEach((t) => { if (t.type !== 'DIRECT' && !db.get('ledger').some((e) => e.ref === t.id)) probs.push(t.id + ' has no stock entry.'); });
      db.get('ledger').forEach((e) => { if (/^(IN|OUT)-/.test(e.ref) && !ids.has(e.ref)) probs.push('Stock entry for missing transaction ' + e.ref + '.'); });
      box.querySelector('#chkOut').innerHTML = probs.length ? '<div class="banner err"><ul>' + probs.slice(0, 10).map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul></div>' : '<div class="banner ok">Stock ledger is consistent with all transactions.</div>';
    };
    const u = box.querySelector('#undo');
    if (u) u.onclick = async () => {
      if (!(await ui.confirm({ title: 'Undo last restore', message: 'Put back the data that was in this browser before the last restore? Attachments are not affected.', okText: 'Undo restore' }))) return;
      try { const x = JSON.parse(localStorage.getItem('gl:before-restore')); db.replaceAll(x.data); localStorage.removeItem('gl:before-restore'); location.reload(); } catch (e) { ui.toast('Could not undo: ' + e.message, 'err'); }
    };
    box.querySelector('#wipe').onclick = async () => {
      if (!(await ui.confirm({ title: 'Erase all data', html: 'This permanently deletes every transaction, party, godown, document and attachment in this browser. <strong>Download a backup first.</strong>', okText: 'Erase everything', danger: true }))) return;
      if (!(await ui.confirm({ title: 'Are you sure?', message: 'This cannot be undone.', okText: 'Yes, erase', danger: true }))) return;
      try { await GL.files.clear(); } catch (e) { /* ignore */ }
      const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('gl:') === 0) keys.push(k); }
      keys.forEach((k) => localStorage.removeItem(k)); location.hash = '#/home'; location.reload();
    };
  }

  /* ---------------- boot ---------------- */
  function boot() {
    const unsaved = () => null;
    window.addEventListener('beforeunload', unsaved);
    route();
    if (!db.available()) drawBanners();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
