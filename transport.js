/* GrainLedger - transport.js : trucks, trips and freight */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;
  const TR = (GL.trucks = {});

  TR.find = (no) => { const n = U.normTruck(no); return n ? db.get('trucks').find((t) => U.normTruck(t.number) === n) : null; };
  /** Finds or creates a truck (not saved until the caller commits 'trucks'). Fills blank driver details. */
  TR.ensure = (no, driver, mobile) => {
    const number = U.cleanTruck(no);
    if (!number) return null;
    let t = TR.find(number);
    if (!t) { t = { id: U.uid('T'), number, driver: driver || '', mobile: mobile || '', owner: '', remarks: '' }; db.get('trucks').push(t); }
    else {
      if (!t.driver && driver) t.driver = driver;
      if (!t.mobile && mobile) t.mobile = mobile;
    }
    return t;
  };
  TR.trips = (number) => db.get('transactions').filter((t) => t.truckNo && U.normTruck(t.truckNo) === U.normTruck(number));
  TR.stats = (number) => {
    const trips = TR.trips(number);
    return { trips: trips.length, freight: trips.reduce((a, t) => a + U.num(t.freight), 0), kg: trips.reduce((a, t) => a + U.num(t.net), 0), list: trips };
  };

  TR.editor = (id, done) => {
    const t = id ? GL.by('trucks', id) : { number: '', driver: '', mobile: '', owner: '', remarks: '' };
    const h = ui.modal({
      title: id ? 'Edit truck' : 'Add truck',
      body: '<form class="form-grid" novalidate>' +
        ui.fld('trNo', 'Truck registration number', '<input id="trNo" value="' + esc(t.number) + '" style="text-transform:uppercase" placeholder="e.g. MP09 HG 1234">', { req: 1, cls: 'span2' }) +
        ui.fld('trDr', 'Driver name', '<input id="trDr" value="' + esc(t.driver) + '">') +
        ui.fld('trMo', 'Driver mobile', '<input id="trMo" type="tel" inputmode="tel" value="' + esc(t.mobile) + '">') +
        ui.fld('trOw', 'Vehicle owner', '<input id="trOw" value="' + esc(t.owner) + '">', { cls: 'span2' }) +
        ui.fld('trRe', 'Remarks', '<input id="trRe" value="' + esc(t.remarks) + '">', { cls: 'span2' }) +
        '<div class="form-error span2" id="trE"></div></form>',
      buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: 'Save truck', cls: 'btn-primary', onClick: () => {
          const v = (k) => h.body.querySelector('#' + k).value.trim();
          const err = (m) => { h.body.querySelector('#trE').textContent = m; return false; };
          if (!U.normTruck(v('trNo'))) return err('Enter the truck registration number.');
          const dup = db.get('trucks').find((x) => x.id !== id && U.normTruck(x.number) === U.normTruck(v('trNo')));
          if (dup) return err('This truck is already in the list.');
          if (v('trMo') && !U.isMobile(v('trMo'))) return err('Enter a valid mobile number.');
          const oldNo = t.number;
          const data = { number: U.cleanTruck(v('trNo')), driver: v('trDr'), mobile: v('trMo'), owner: v('trOw'), remarks: v('trRe') };
          if (id) {
            Object.assign(t, data);
            // keep transactions linked if the registration text changed
            if (U.normTruck(oldNo) !== U.normTruck(data.number)) db.get('transactions').forEach((x) => { if (U.normTruck(x.truckNo) === U.normTruck(oldNo)) x.truckNo = data.number; });
          } else db.get('trucks').push(Object.assign({ id: U.uid('T') }, data));
          if (!db.commit(['trucks', 'transactions'])) return err('Could not save: browser storage is full or blocked.');
          ui.toast('Truck saved'); if (done) done();
        }
      }]
    });
  };

  GL.pages.transport = (el) => {
    const st = { tab: 'trucks', q: '', truck: '', from: '', to: '' };
    function shell() {
      el.innerHTML = '<div class="page-head"><div><h1>Transport</h1><p class="muted">Trucks are added automatically from transactions. Trips and freight are counted from your records.</p></div><div class="head-actions"><button class="btn btn-primary" id="tAdd">Add truck</button></div></div>' +
        '<div class="tabs"><button class="tab" data-tab="trucks">Trucks</button><button class="tab" data-tab="records">Transport records</button></div><div id="tBody"></div>';
      el.querySelector('#tAdd').onclick = () => TR.editor(null, () => { closeTop(); draw(); });
      el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; draw(); } };
    }
    function closeTop() { const b = document.querySelectorAll('.modal-backdrop'); if (b.length) b[b.length - 1].querySelector('[data-close]').click(); }
    function draw() {
      el.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === st.tab));
      const body = el.querySelector('#tBody');
      if (st.tab === 'trucks') {
        body.innerHTML = '<div class="card"><div class="filters">' + ui.fld('tq', 'Search', '<input id="tq" type="search" placeholder="Truck, driver or owner" value="' + esc(st.q) + '">') + '</div><div class="table-wrap"><table class="t cards-m" id="tkT"></table></div></div>';
        const render = () => {
          const q = U.norm(st.q);
          const list = db.get('trucks').filter((t) => !q || U.norm([t.number, t.driver, t.owner, t.mobile].join(' ')).includes(q)).sort((a, b) => a.number.localeCompare(b.number));
          body.querySelector('#tkT').innerHTML = '<thead><tr><th>Truck</th><th>Driver</th><th>Driver mobile</th><th>Owner</th><th class="num">Trips</th><th class="num">Total freight</th><th></th></tr></thead><tbody>' +
            (list.length ? list.map((t) => { const s = TR.stats(t.number); return '<tr><td data-label="Truck"><strong>' + esc(t.number) + '</strong></td><td data-label="Driver">' + esc(t.driver || '—') + '</td><td data-label="Mobile">' + esc(t.mobile || '—') + '</td><td data-label="Owner">' + esc(t.owner || '—') + '</td><td class="num" data-label="Trips">' + s.trips + '</td><td class="num" data-label="Freight">' + U.money(s.freight) + '</td><td class="row-actions"><button class="btn btn-sm btn-ghost" data-hist="' + esc(t.id) + '">History</button><button class="btn btn-sm btn-ghost" data-edit="' + esc(t.id) + '">Edit</button><button class="btn btn-sm btn-ghost" data-del="' + esc(t.id) + '">Delete</button></td></tr>'; }).join('') : '<tr><td colspan="7" class="empty">No trucks yet. Enter a truck number in a transaction or add one here.</td></tr>') + '</tbody>';
        };
        render();
        body.querySelector('#tq').addEventListener('input', (e) => { st.q = e.target.value; render(); });
        body.onclick = async (e) => {
          const hi = e.target.closest('[data-hist]'), ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
          if (hi) {
            const t = GL.by('trucks', hi.dataset.hist); const s = TR.stats(t.number);
            const b = document.createElement('div');
            b.innerHTML = '<div class="stats small-stats"><div class="stat"><div class="stat-l">Trips</div><div class="stat-v">' + s.trips + '</div></div><div class="stat"><div class="stat-l">Total freight</div><div class="stat-v">' + U.money(s.freight) + '</div></div><div class="stat"><div class="stat-l">Quantity carried</div><div class="stat-v">' + U.n(s.kg / 100) + ' qtl</div></div></div><div id="thList"></div>';
            ui.modal({ title: t.number + ' - trip history', size: 'xl', body: b, buttons: [{ label: 'Close', cls: 'btn-primary' }] });
            GL.tx.renderList(b.querySelector('#thList'), { truck: t.number, pageSize: 10, compact: true });
          }
          if (ed) TR.editor(ed.dataset.edit, () => { closeTop(); draw(); });
          if (del) {
            const t = GL.by('trucks', del.dataset.del);
            if (TR.stats(t.number).trips) { ui.alert('Cannot delete', 'This truck has transactions. Trucks with trips cannot be deleted.'); return; }
            if (!(await ui.confirm({ title: 'Delete truck', message: 'Delete ' + t.number + '?', okText: 'Delete', danger: true }))) return;
            db.set('trucks', db.get('trucks').filter((x) => x.id !== t.id)); db.commit(['trucks']); ui.toast('Truck deleted'); draw();
          }
        };
      } else {
        body.onclick = null;
        body.innerHTML = '<div class="card"><div class="filters">' +
          ui.fld('rTruck', 'Truck', '<select id="rTruck">' + ui.opts(db.get('trucks').map((t) => [t.number, t.number]), st.truck, 'All trucks') + '</select>') +
          ui.fld('rFrom', 'From date', '<input id="rFrom" type="date" value="' + st.from + '">') + ui.fld('rTo', 'To date', '<input id="rTo" type="date" value="' + st.to + '">') + '</div><div id="rSum"></div><div class="table-wrap"><table class="t cards-m" id="rT"></table></div></div>';
        const render = () => {
          const rows = db.get('transactions').filter((t) => t.truckNo && (!st.truck || U.normTruck(t.truckNo) === U.normTruck(st.truck)) && (!st.from || t.date >= st.from) && (!st.to || t.date <= st.to)).sort((a, b) => (a.date < b.date ? 1 : -1));
          const fr = rows.reduce((a, t) => a + U.num(t.freight), 0);
          body.querySelector('#rSum').innerHTML = '<p class="muted">' + rows.length + ' trips · total freight <strong>' + U.money(fr) + '</strong></p>';
          body.querySelector('#rT').innerHTML = '<thead><tr><th>Date</th><th>Transaction</th><th>Truck</th><th>Driver</th><th>Movement</th><th>Grain</th><th class="num">Net kg</th><th class="num">Freight</th></tr></thead><tbody>' +
            (rows.length ? rows.map((t) => '<tr><td data-label="Date">' + U.fmtDate(t.date) + '</td><td data-label="Transaction"><a href="#/transactions?q=' + esc(t.id) + '">' + esc(t.id) + '</a></td><td data-label="Truck">' + esc(t.truckNo) + '</td><td data-label="Driver">' + esc(t.driver || '—') + '</td><td data-label="Movement">' + GL.tx.label[t.type] + '</td><td data-label="Grain">' + esc(GL.name.grain(t.grainId)) + '</td><td class="num" data-label="Net kg">' + U.n(t.net) + '</td><td class="num" data-label="Freight">' + U.money(t.freight) + '</td></tr>').join('') : '<tr><td colspan="8" class="empty">No trips match.</td></tr>') + '</tbody>';
        };
        render();
        ['rTruck', 'rFrom', 'rTo'].forEach((id) => body.querySelector('#' + id).addEventListener('change', (e) => { st[{ rTruck: 'truck', rFrom: 'from', rTo: 'to' }[id]] = e.target.value; render(); }));
      }
    }
    shell(); draw();
  };
})();
