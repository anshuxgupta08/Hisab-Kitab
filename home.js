/* GrainLedger - home.js : Home (gateway) page, everything grouped by category */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc;
  const GROUPS = [
    { t: 'Transactions', c: 'g-tx', items: [['inward', 'Inward', 'Buy grain into a godown'], ['outward', 'Outward', 'Sell grain from a godown'], ['direct', 'Direct Trade', 'Buy and sell on one truck'], ['returns', 'Returns', 'Sales and purchase returns'], ['transactions', 'All Transactions', 'Full history, edit and print']] },
    { t: 'Accounts', c: 'g-ac', items: [['payments', 'Payments & Balances', 'Receive, pay, who owes whom'], ['cashbook', 'Cash & Bank', 'Accounts, transfers, books'], ['expenses', 'Expenses', 'Rent, salary, electricity'], ['finance', 'Profit & Loss', 'Net profit, position, GST']] },
    { t: 'Inventory', c: 'g-iv', items: [['inventory', 'Stock', 'Current stock and movements'], ['godowns', 'Godowns', 'Add and manage godowns']] },
    { t: 'Masters', c: 'g-ms', items: [['parties', 'Parties', 'Suppliers, buyers, ledgers'], ['transport', 'Transport', 'Trucks, drivers, freight']] },
    { t: 'Reports', c: 'g-rp', items: [['dashboard', 'Dashboard', 'Charts and period summary'], ['reports', 'Bills & Reports', 'Reprint bills, export Excel']] },
    { t: 'Setup', c: 'g-st', items: [['settings', 'Company Settings', 'Company, grains, tax, backup']] }
  ];
  GL.pages.home = (el) => {
    const co = db.get('company') || {}, N = GL.nav, ic = (k) => { const n = N.NAV.find((x) => x[0] === k); return n ? N.icon(n[2]) : ''; };
    el.innerHTML = '<div class="home-head"><div><h1>' + esc(co.name || 'GrainLedger') + '</h1><p class="muted">' + new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '</p></div>' + (window.__glInstall ? '<button class="btn btn-ghost" id="installBtn">Install app</button>' : '') + '</div>' +
      '<div class="home-grid">' + GROUPS.map((g) => '<section class="hg ' + g.c + '"><h2>' + g.t + '</h2>' + g.items.map((i) => '<a class="hi" href="#/' + i[0] + '"><span class="hi-ic">' + ic(i[0]) + '</span><span class="hi-tx"><strong>' + i[1] + '</strong><small>' + i[2] + '</small></span></a>').join('') + '</section>').join('') + '</div>';
    const ib = el.querySelector('#installBtn');
    if (ib) ib.onclick = async () => { const e = window.__glInstall; if (!e) return; e.prompt(); try { await e.userChoice; } catch (x) { /* ignore */ } window.__glInstall = null; ib.remove(); };
  };
  document.addEventListener('gl:installable', () => { const v = document.getElementById('view'); if (v && document.body.classList.contains('on-home')) GL.pages.home(v); });
})();
