GrainLedger - Grain Trading & Inventory Management (HTML, CSS, vanilla JS)

How to run
 1. Unzip the folder.
 2. Open a terminal in the folder and run:  python3 -m http.server 8080
    (or host the folder on any static website host)
 3. Open http://localhost:8080 in Chrome, Edge or Safari.

Data is stored in your browser (localStorage + IndexedDB). It does not sync between devices.
Download a backup from Company Settings regularly.
Libraries (included offline in lib/): ExcelJS 4.4.0, jsPDF 2.5.2.

=== NEW: Accounts (payments, cash, expenses, returns, P&L) ===
- Payments & Balances: Receive / Pay money for any party. Party baaki (To receive / To pay) automatic.
- Cash & Bank: multiple accounts, transfers, capital / loan / drawings, per-account book.
- Expenses: rent, salary, electricity etc. - net profit se minus hote hain.
- Returns: Sales return / Purchase return (stock aur party balance automatic).
- Entries mein Mandi fee, Commission aur Other deduction (kg) fields.
- Party ledger: opening balance + Dr/Cr running balance.
- Profit & Loss, Financial position aur GST summary: "Profit & Loss" page.
- Excel workbook ab 13 sheets ka hai.
Note: Returns ke liye Credit Note print abhi nahi hai.
- Home page (gateway): sab kuch categories mein; hamburger/sidebar hata diya. Logo/naam click = Home.

=== Rate per KG + PWA ===
- Quintal har jagah se hata diya. Rate ab per kg hai, amount = kg x rate. Purana data (per quintal) pehli baar khulne par apne aap per kg mein badal jaata hai.
- PWA: pehli baar internet/server se kholo, phir offline bhi chalta hai. Install ke liye Chrome/Edge mein address bar ka install icon ya Home par "Install app".
- Phone par install ke liye app HTTPS par honi chahiye (ya localhost). Sirf http://192.168.x.x par install option nahi aata, offline cache bhi nahi chalega.
- Files badalne par sw.js mein VERSION number badha do, taaki naya version load ho.
