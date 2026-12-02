/* GrainLedger - returns.js : sales returns (grain comes back) and purchase returns (grain goes back to supplier) */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui, INV = GL.inv;
  const RT = (GL.returns = {});
  RT.label = { SALE_RETURN: 'Sales return', PURCHASE_RETURN: 'Purchase return' };

  RT.entryFor = (r) => {
    const base = { id: U.uid('L'), seq: db.nextSeq(), date: r.date, godownId: r.godownId, grainId: r.grainId, quality: r.quality || 'Standard', ref: r.id };
    if (r.kind === 'SALE_RETURN') return Object.assign(base, { type: 'SRETURN', bags: U.num(r.bags), kg: U.num(r.kg), value: U.num(r.cost) });
    return Object.assign(base, { type: 'PRETURN', bags: -U.num(r.bags), kg: -U.num(r.kg) });
  };

  RT.remove = async (id) => {
    const r = GL.by('returns', id);
    if (!r) return false;
    if (!(await ui.confirm({ title: 'Delete return', html: 'Delete <strong>' + esc(id) + '</strong> (' + esc(RT.label[r.kind]) + ' · ' + U.money(r.amount) + ')? The stock and the party balance are reversed.', okText: 'Delete', danger: true }))) return false;
    const ledger = db.get('ledger').filter((e) => e.ref !== id);
    const v = INV.validate(ledger);
    if (!v.ok) { ui.alert('This return cannot be deleted', esc(v.error) + '<br><span class="muted small">Later sales depend on this stock.</span>'); return false; }
    db.set('ledger', ledger); db.set('returns', db.get('returns').filter((x) => x.id !== id));
    if (!db.commit(['returns', 'ledger'])) { ui.toast('Could not save: browser storage is full or blocked.', 'err'); return false; }
    ui.toast(id + ' deleted'); document.dispatchEvent(new CustomEvent('gl:changed'));
    return true;
  };

  RT.dialog = (kind, editId, onSaved) => {
    const editing = editId ? GL.by('returns', editId) : null;
    kind = editing ? editing.kind : kind;
    const sale = kind === 'SALE_RETURN';
    const r = editing || { date: U.today(), partyId: '', godownId: (db.get('godowns')[0] || {}).id, grainId: (db.get('grains')[0] || {}).id, quality: '', bags: '', kg: '', rate: '', refTxnId: '', note: '' };
    const godowns = db.get('godowns'), grains = db.get('grains');
    if (!godowns.length) { ui.alert('No godown', 'Create a godown first.'); return; }
    const f = ui.fld('r_date', 'Date', '<input id="r_date" type="date" value="' + esc(r.date) + '">', { req: 1 }) +
      ui.fld('r_party', sale ? 'Returned by (buyer)' : 'Returned to (supplier)', '<input id="r_party" list="dlRP" autocomplete="off" value="' + esc(r.partyId ? GL.name.party(r.partyId) : '') + '"><datalist id="dlRP">' + db.get('parties').map((p) => '<option value="' + esc(p.name) + '">').join('') + '</datalist>', { req: 1 }) +
      ui.fld('r_ref', 'Against bill (optional)', '<select id="r_ref"><option value="">Not linked to a bill</option></select>', { cls: 'span2', hint: 'Pick the original bill to fill grain, godown and rate automatically.' }) +
      ui.fld('r_godown', sale ? 'Goes back into godown' : 'Taken out of godown', '<select id="r_godown">' + ui.opts(godowns.map((g) => [g.id, g.name]), r.godownId) + '</select>', { req: 1 }) +
      ui.fld('r_grain', 'Grain', '<select id="r_grain">' + ui.opts(grains.map((g) => [g.id, g.name]), r.grainId) + '</select>', { req: 1 }) +
      ui.fld('r_q', 'Quality', '<input id="r_q" value="' + esc(r.quality) + '" placeholder="e.g. FAQ">') +
      ui.fld('r_bags', 'Bags', '<input id="r_bags" type="number" min="0" step="any" inputmode="decimal" value="' + esc(r.bags) + '">') +
      ui.fld('r_kg', 'Net weight (kg)', '<input id="r_kg" type="number" min="0" step="any" inputmode="decimal" value="' + esc(r.kg) + '">', { req: 1 }) +
      ui.fld('r_rate', 'Rate (₹ per kg)', '<input id="r_rate" type="number" min="0" step="any" inputmode="decimal" value="' + esc(r.rate) + '">', { req: 1 }) +
      ui.fld('r_amt', sale ? 'Credit to buyer (₹)' : 'Refund from supplier (₹)', '<input id="r_amt" readonly>', { hint: 'Weight (kg) × rate' }) +
      ui.fld('r_note', 'Reason / note', '<input id="r_note" value="' + esc(r.note || '') + '" placeholder="e.g. moisture, wrong quality">', { cls: 'span2' }) +
      '<div class="stock-hint span2" id="r_hint"></div><div class="form-error span2" id="r_err"></div>';
    const h = ui.modal({
      title: editing ? 'Edit ' + editing.id : (sale ? 'New sales return' : 'New purchase return'), size: 'lg', body: '<form class="form-grid" novalidate>' + f + '</form>',
      buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: 'Save return', cls: 'btn-primary', onClick: () => {
          const g = (id) => h.body.querySelector('#' + id).value.trim();
          const err = (m) => { h.body.querySelector('#r_err').textContent = m; return false; };
          const kg = U.num(g('r_kg')), rate = U.num(g('r_rate')), bags = U.num(g('r_bags'));
          if (!g('r_party')) return err('Enter the party name.');
          if (kg <= 0) return err('Enter the weight in kg.');
          if (rate <= 0) return err('Enter the rate per kg.');
          const rec = Object.assign({}, r, { kind, date: g('r_date'), godownId: g('r_godown'), grainId: g('r_grain'), quality: g('r_q') || 'Standard', bags, kg, rate, amount: U.r2(kg * rate), refTxnId: g('r_ref'), note: g('r_note') });
          if (!editing) { const info = GL.ids.gen(sale ? 'SR' : 'PR', rec.date, db.get('returns')); rec.id = info.id; rec.createdAt = Date.now(); rec._info = info; }
          const had = !!GL.parties.find(g('r_party'));
          const p = GL.parties.ensure(g('r_party'), sale ? 'Buyer' : 'Supplier');
          rec.partyId = p.id;
          const base = db.get('ledger').filter((e) => e.ref !== rec.id);
          if (sale) {
            const ref = rec.refTxnId && GL.by('transactions', rec.refTxnId);
            if (ref && ref.type === 'OUTWARD' && U.num(ref.net) > 0) {
              const cogs = INV.replay(base).cogs[ref.id] || INV.state().cogs[ref.id] || 0;
              rec.cost = U.r2(cogs * Math.min(1, kg / ref.net));
            } else rec.cost = rec.amount;
          }
          const ledger = base.concat([RT.entryFor(rec)]);
          const v = INV.validate(ledger);
          if (!v.ok) { if (!had) db.set('parties', db.get('parties').filter((x) => x.id !== p.id)); return err(v.error); }
          const info = rec._info; delete rec._info;
          if (editing) db.set('returns', db.get('returns').map((x) => (x.id === rec.id ? rec : x))); else { db.get('returns').push(rec); db.get('counters')[info.ck] = info.n; }
          db.set('ledger', ledger);
          if (!db.commit(['returns', 'ledger', 'counters', 'meta', 'parties'])) return err('Could not save: browser storage is full or blocked.');
          ui.toast(rec.id + ' saved' + (had ? '' : ' · new party ledger: ' + p.name));
          document.dispatchEvent(new CustomEvent('gl:changed'));
          if (onSaved) onSaved(rec);
        }
      }]
    });
    const q = (id) => h.body.querySelector('#' + id);
    const calc = () => { const a = U.r2(U.num(q('r_kg').value) * U.num(q('r_rate').value)); q('r_amt').value = U.moneyPlain(a); };
    const hint = () => {
      const box = q('r_hint');
      if (sale) { box.className = 'stock-hint span2'; box.textContent = 'The returned grain is added back to the godown stock, and the buyer\'s balance is reduced.'; return; }
      const st = INV.stockOf(q('r_godown').value, q('r_grain').value, q('r_q').value.trim() || 'Standard', editing && editing.id);
      box.className = 'stock-hint span2 ' + (st.kg > 0 ? 'ok' : 'bad');
      box.innerHTML = st.kg > 0 ? 'In stock here: <strong>' + U.n(st.kg) + ' kg</strong> · ' + U.n(st.bags) + ' bags. Returned grain leaves the godown and the supplier\'s balance is reduced.' : 'No stock of this grain and quality in this godown to return.';
    };
    const fillRefs = () => {
      const p = GL.parties.find(q('r_party').value);
      const list = p ? db.get('transactions').filter((t) => t.type === (sale ? 'OUTWARD' : 'INWARD') && t.partyId === p.id).sort((a, b) => (a.date < b.date ? 1 : -1)) : [];
      q('r_ref').innerHTML = '<option value="">Not linked to a bill</option>' + list.map((t) => '<option value="' + esc(t.id) + '"' + (t.id === r.refTxnId ? ' selected' : '') + '>' + esc(t.id + ' · ' + U.fmtDate(t.date) + ' · ' + GL.name.grain(t.grainId) + ' · ' + U.n(t.net) + ' kg · ₹' + U.moneyPlain(t.rate)) + '</option>').join('');
    };
    q('r_party').addEventListener('input', fillRefs); q('r_party').addEventListener('change', fillRefs);
    q('r_ref').addEventListener('change', () => {
      const t = GL.by('transactions', q('r_ref').value);
      if (!t) return;
      q('r_godown').value = t.godownId; q('r_grain').value = t.grainId; q('r_q').value = t.quality || ''; q('r_rate').value = t.rate;
      if (!q('r_kg').value) { q('r_kg').value = t.net; q('r_bags').value = t.bags; }
      calc(); hint();
    });
    ['r_kg', 'r_rate'].forEach((id) => q(id).addEventListener('input', calc));
    ['r_godown', 'r_grain'].forEach((id) => q(id).addEventListener('change', hint)); q('r_q').addEventListener('input', hint);
    fillRefs(); calc(); hint();
  };

  GL.pages.returns = (el) => {
    function shell() {
      const all = db.get('returns');
      const sum = (k) => all.filter((r) => r.kind === k).reduce((a, r) => a + r.amount, 0);
      el.innerHTML = '<div class="page-head"><div><h1>Returns</h1><p class="muted">Grain sent back by a buyer, or sent back to a supplier. Stock, party balance and profit are corrected automatically.</p></div>' +
        '<div class="head-actions"><button class="btn btn-primary btn-lg" id="rtS">+ Sales return</button><button class="btn btn-ghost btn-lg" id="rtP">+ Purchase return</button></div></div>' +
        '<div class="stats three mini"><div class="stat"><div class="stat-l">Sales returns</div><div class="stat-v">' + U.money(sum('SALE_RETURN')) + '</div><div class="stat-s">credited to buyers</div></div><div class="stat"><div class="stat-l">Purchase returns</div><div class="stat-v">' + U.money(sum('PURCHASE_RETURN')) + '</div><div class="stat-s">refunded by suppliers</div></div><div class="stat"><div class="stat-l">Entries</div><div class="stat-v">' + all.length + '</div><div class="stat-s">all time</div></div></div><div id="rtList"></div>';
      const after = () => { GL.acc.closeTop(); shell(); };
      el.querySelector('#rtS').onclick = () => RT.dialog('SALE_RETURN', null, after);
      el.querySelector('#rtP').onclick = () => RT.dialog('PURCHASE_RETURN', null, after);
      const cmp = { new: (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt), old: (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt), hi: (a, b) => b.amount - a.amount };
      ui.filterCards(el.querySelector('#rtList'), {
        fields: [{ k: 'q', label: 'Search', kind: 'search' }, { k: 'kind', label: 'Type', kind: 'select', opts: [['SALE_RETURN', 'Sales return'], ['PURCHASE_RETURN', 'Purchase return']], all: 'All returns' }, { k: 'from', label: 'From date', kind: 'date' }, { k: 'to', label: 'To date', kind: 'date' }],
        sorts: [['new', 'Newest first', cmp.new], ['old', 'Oldest first', cmp.old], ['hi', 'Amount: high to low', cmp.hi]],
        items: (s) => { const q = U.norm(s.q); return db.get('returns').filter((r) => (!s.kind || r.kind === s.kind) && (!s.from || r.date >= s.from) && (!s.to || r.date <= s.to) && (!q || U.norm([r.id, GL.name.party(r.partyId), GL.name.grain(r.grainId), r.note].join(' ')).includes(q))); },
        card: (r) => '<article class="ecard ' + (r.kind === 'SALE_RETURN' ? 'e-outward' : 'e-inward') + '"><div class="ec-top"><span class="ec-id">' + esc(r.id) + '</span><span class="muted small">' + U.fmtDate(r.date) + '</span></div><div class="ec-party"><a class="plink" href="#/ledger?party=' + esc(r.partyId) + '">' + esc(GL.name.party(r.partyId)) + '</a></div>' +
          '<div class="ec-grain">' + esc(RT.label[r.kind]) + ' · ' + esc(GL.name.grain(r.grainId)) + ' · ' + esc(r.quality || '') + ' · ' + esc(GL.name.godown(r.godownId)) + (r.refTxnId ? ' · bill ' + esc(r.refTxnId) : '') + (r.note ? ' · ' + esc(r.note) : '') + '</div>' +
          '<div class="ec-nums"><span><b>' + U.n(r.bags) + '</b> bags</span><span><b>' + U.n(r.kg) + '</b> kg</span><span>₹<b>' + U.moneyPlain(r.rate) + '</b>/kg</span></div><div class="ec-foot"><div class="ec-amt">' + U.money(r.amount) + '</div><div class="ec-actions"><button class="btn btn-xs btn-ghost" data-redit="' + esc(r.id) + '">Edit</button><button class="btn btn-xs btn-ghost danger" data-rdel="' + esc(r.id) + '">Delete</button></div></div></article>',
        summary: (items) => items.length + (items.length === 1 ? ' return' : ' returns') + ' · ' + U.money(items.reduce((a, r) => a + r.amount, 0)),
        empty: (f) => (f ? 'No returns match your search.' : 'No returns yet. Use the buttons above when grain comes back or goes back.'),
        onClick: async (e) => { const ed = e.target.closest('[data-redit]'), del = e.target.closest('[data-rdel]'); if (ed) RT.dialog(null, ed.dataset.redit, after); if (del && (await RT.remove(del.dataset.rdel))) shell(); }
      });
    }
    shell();
  };
})();
