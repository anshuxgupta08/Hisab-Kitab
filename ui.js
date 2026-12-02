/* GrainLedger - ui.js : toasts, modals, confirm dialogs, file preview and shared widgets */
(function () {
  'use strict';
  const GL = window.GL;
  const U = GL.util;
  const esc = U.esc;
  const ui = (GL.ui = {});
  GL.$ = (s, r) => (r || document).querySelector(s);
  GL.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  /* ---- toast ---- */
  ui.toast = (msg, kind) => {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || 'ok');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 6000 : 3200);
  };

  /* ---- modal ---- */
  const stack = [];
  ui.modal = (o) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = '<div class="modal ' + (o.size || '') + '" role="dialog" aria-modal="true"><div class="modal-head"><h3></h3><button type="button" class="icon-btn" data-close aria-label="Close">&times;</button></div><div class="modal-body"></div><div class="modal-foot"></div></div>';
    const body = back.querySelector('.modal-body');
    const foot = back.querySelector('.modal-foot');
    back.querySelector('h3').textContent = o.title || '';
    if (typeof o.body === 'string') body.innerHTML = o.body; else if (o.body) body.appendChild(o.body);
    const h = {
      el: back, body, foot,
      close(result) {
        const i = stack.indexOf(h);
        if (i >= 0) stack.splice(i, 1);
        back.remove();
        if (!stack.length) document.body.classList.remove('modal-open');
        if (o.onClose) o.onClose(result);
      },
      setTitle(t) { back.querySelector('h3').textContent = t; },
      setButtons(btns) {
        foot.innerHTML = '';
        foot.style.display = btns && btns.length ? '' : 'none';
        (btns || []).forEach((b) => {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'btn ' + (b.cls || '');
          el.textContent = b.label;
          el.addEventListener('click', async () => {
            if (b.onClick) { const r = await b.onClick(h, el); if (r === false) return; }
            if (b.close !== false) h.close(b.value);
          });
          foot.appendChild(el);
        });
      }
    };
    h.setButtons(o.buttons || [{ label: 'Close', cls: 'btn-ghost' }]);
    back.querySelector('[data-close]').addEventListener('click', () => h.close());
    stack.push(h);
    document.body.appendChild(back);
    document.body.classList.add('modal-open');
    const first = body.querySelector('input:not([type=hidden]):not([type=file]),select,textarea');
    if (first && o.focus !== false && window.innerWidth > 720) first.focus();
    return h;
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stack.length) stack[stack.length - 1].close();
  });

  ui.confirm = (o) => new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    ui.modal({
      title: o.title || 'Please confirm',
      size: 'sm',
      body: '<p class="confirm-msg">' + (o.html || esc(o.message || '')) + '</p>',
      onClose: () => fin(false),
      buttons: [
        { label: o.cancelText || 'Cancel', cls: 'btn-ghost', onClick: () => fin(false) },
        { label: o.okText || 'Confirm', cls: o.danger ? 'btn-danger' : 'btn-primary', onClick: () => fin(true) }
      ]
    });
  });
  ui.alert = (title, html) => ui.modal({ title, size: 'sm', body: '<div class="confirm-msg">' + html + '</div>', buttons: [{ label: 'OK', cls: 'btn-primary' }] });

  /* ---- downloads / files ---- */
  ui.saveBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  };
  ui.saveText = (text, name, mime) => ui.saveBlob(new Blob([text], { type: mime || 'text/plain' }), name);
  ui.fileSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  ui.kindLabel = { kata: 'Kata slip', purchaseBill: 'Purchase bill', salesBill: 'Sales bill', other: 'Other document' };

  ui.previewFile = (rec) => {
    const url = URL.createObjectURL(rec.blob);
    const isPdf = rec.type === 'application/pdf';
    const body = isPdf
      ? '<iframe class="preview-frame" src="' + url + '" title="' + esc(rec.name) + '"></iframe><p class="muted small">If the PDF does not display on this device, use Open or Download.</p>'
      : '<div class="preview-img"><img src="' + url + '" alt="' + esc(rec.name) + '"></div>';
    ui.modal({
      title: (ui.kindLabel[rec.kind] || 'Attachment') + ' - ' + rec.name,
      size: 'lg',
      body,
      onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000),
      buttons: [
        { label: 'Open in new tab', cls: 'btn-ghost', close: false, onClick: () => { window.open(url, '_blank'); } },
        { label: 'Download', cls: 'btn-ghost', close: false, onClick: () => ui.saveBlob(rec.blob, rec.name) },
        { label: 'Close', cls: 'btn-primary' }
      ]
    });
  };

  /** Attachment list for a saved transaction: preview / download buttons. */
  ui.attachmentList = async (txnId, container) => {
    let recs = [];
    try { recs = await GL.files.byTxn(txnId); } catch (e) { container.innerHTML = '<p class="muted small">Attachments are unavailable in this browser.</p>'; return recs; }
    if (!recs.length) { container.innerHTML = '<p class="muted small">No attachments.</p>'; return recs; }
    container.innerHTML = recs.map((r) =>
      '<div class="att-row"><div><strong>' + esc(ui.kindLabel[r.kind] || 'Attachment') + '</strong><div class="muted small">' + esc(r.name) + ' · ' + ui.fileSize(r.size) + '</div></div>' +
      '<div class="row-actions"><button type="button" class="btn btn-sm btn-ghost" data-prev="' + esc(r.id) + '">Preview</button><button type="button" class="btn btn-sm btn-ghost" data-dl="' + esc(r.id) + '">Download</button></div></div>'
    ).join('');
    container.onclick = (e) => {
      const p = e.target.closest('[data-prev]'), d = e.target.closest('[data-dl]');
      const rec = recs.find((r) => r.id === (p ? p.dataset.prev : d ? d.dataset.dl : ''));
      if (!rec) return;
      if (p) ui.previewFile(rec); else ui.saveBlob(rec.blob, rec.name);
    };
    return recs;
  };

  ui.downloadAllFiles = async (txnId) => {
    let recs = [];
    try { recs = await GL.files.byTxn(txnId); } catch (e) { ui.toast('Attachments are unavailable in this browser.', 'err'); return; }
    if (!recs.length) { ui.toast('This transaction has no attachments.', 'err'); return; }
    recs.forEach((r, i) => setTimeout(() => ui.saveBlob(r.blob, txnId + '_' + (r.kind || 'file') + '_' + r.name), i * 400));
  };

  /* ---- misc helpers ---- */
  ui.opts = (arr, sel, blank) => (blank != null ? '<option value="">' + esc(blank) + '</option>' : '') +
    arr.map((a) => { const v = Array.isArray(a) ? a[0] : a, l = Array.isArray(a) ? a[1] : a; return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
  ui.fld = (id, label, input, o) => {
    o = o || {};
    return '<div class="field ' + (o.cls || '') + '"><label for="' + id + '">' + label + (o.req ? ' <span class="req">*</span>' : '') + '</label>' + input + (o.hint ? '<div class="hint">' + o.hint + '</div>' : '') + '</div>';
  };
  ui.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  ui.pager = (el, total, page, size, onPage, onSize) => {
    const pages = Math.max(1, Math.ceil(total / size));
    const from = total ? (page - 1) * size + 1 : 0;
    const to = Math.min(total, page * size);
    el.innerHTML = '<div class="pager"><span class="muted">' + from + '–' + to + ' of ' + total + '</span><div class="pager-btns">' +
      '<button type="button" class="btn btn-sm btn-ghost" data-pg="prev"' + (page <= 1 ? ' disabled' : '') + '>Previous</button>' +
      '<span class="pg-now">Page ' + page + ' / ' + pages + '</span>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-pg="next"' + (page >= pages ? ' disabled' : '') + '>Next</button></div>' +
      (onSize ? '<label class="pg-size">Rows <select data-size>' + [10, 25, 50, 100].map((n) => '<option' + (n === size ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>' : '') + '</div>';
    el.onclick = (e) => {
      const b = e.target.closest('[data-pg]');
      if (!b || b.disabled) return;
      onPage(b.dataset.pg === 'next' ? page + 1 : page - 1);
    };
    const sel = el.querySelector('[data-size]');
    if (sel) sel.onchange = () => onSize(parseInt(sel.value, 10));
  };

  /**
   * Reusable list of small cards with a collapsible "Search & filter" panel.
   * cfg: { fields:[{k,label,kind:'search'|'select'|'date',opts}], sorts:[[key,label,cmp]], items(state)->array, card(item)->html,
   *        summary(items)->text, empty(hasFilters)->text, onClick(event, redraw) }
   */
  ui.filterCards = (el, cfg) => {
    const st = { sort: cfg.sorts[0][0], limit: 24 };
    cfg.fields.forEach((f) => { st[f.k] = ''; });
    const inputs = cfg.fields.map((f) => {
      const id = 'fc_' + f.k;
      const inp = f.kind === 'select' ? '<select id="' + id + '">' + ui.opts(f.opts, '', f.all || 'All') + '</select>'
        : f.kind === 'date' ? '<input id="' + id + '" type="date">' : '<input id="' + id + '" type="search" placeholder="' + esc(f.placeholder || 'Search…') + '">';
      return ui.fld(id, f.label, inp);
    }).join('');
    el.innerHTML = '<div class="cards-bar"><button type="button" class="btn btn-ghost" id="fcToggle" aria-expanded="false"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg> Search &amp; filter <span class="badge-n" id="fcCount" hidden></span></button><span class="muted small" id="fcSummary"></span></div>' +
      '<div class="filter-panel" id="fcPanel" hidden><div class="filters">' + inputs + ui.fld('fc_sort', 'Sort by', '<select id="fc_sort">' + ui.opts(cfg.sorts.map((x) => [x[0], x[1]]), st.sort) + '</select>') + '<div class="field filter-clear"><button type="button" class="btn btn-ghost" id="fcClear">Clear</button></div></div></div>' +
      '<div class="ecards" id="fcCards"></div><div class="center more-wrap" id="fcMore"></div>';
    const $ = (id) => el.querySelector('#' + id);
    function draw() {
      const cmp = cfg.sorts.find((x) => x[0] === st.sort)[2];
      const items = cfg.items(st).slice().sort(cmp);
      $('fcSummary').textContent = cfg.summary(items);
      const n = cfg.fields.filter((f) => st[f.k]).length; $('fcCount').hidden = !n; $('fcCount').textContent = n;
      const shown = items.slice(0, st.limit);
      $('fcCards').innerHTML = shown.length ? shown.map(cfg.card).join('') : '<div class="empty ecards-empty">' + esc(cfg.empty(n > 0)) + '</div>';
      $('fcMore').innerHTML = items.length > st.limit ? '<button class="btn btn-ghost" id="fcMoreBtn">Show ' + Math.min(24, items.length - st.limit) + ' more (' + (items.length - st.limit) + ' older)</button>' : '';
      const mb = $('fcMoreBtn'); if (mb) mb.onclick = () => { st.limit += 24; draw(); };
    }
    $('fcToggle').onclick = () => { const p = $('fcPanel'); p.hidden = !p.hidden; $('fcToggle').setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) { const f = el.querySelector('#fcPanel input,#fcPanel select'); if (f) f.focus(); } };
    cfg.fields.forEach((f) => { const x = $('fc_' + f.k); x.addEventListener(f.kind === 'search' ? 'input' : 'change', () => { st[f.k] = x.value; st.limit = 24; draw(); }); });
    $('fc_sort').onchange = (e) => { st.sort = e.target.value; draw(); };
    $('fcClear').onclick = () => { cfg.fields.forEach((f) => { st[f.k] = ''; $('fc_' + f.k).value = ''; }); st.limit = 24; draw(); };
    el.addEventListener('click', (e) => { if (cfg.onClick) cfg.onClick(e, draw); });
    draw();
    return { redraw: draw };
  };
  ui.val = (root, id) => { const e = root.querySelector('#' + id); return e ? e.value : ''; };
})();
