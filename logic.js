/* Pure logic: dates, balances, imports and exports. No DOM here, so it can be tested in Node. */
(function (root) {
  const pad = n => String(n).padStart(2, '0');

  function isoDate(y, m, d) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  function todayISO() {
    const t = new Date();
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  }
  /* Parse "11/06/26", "6/8/2026", "2026-08-06". order = 'DMY' or 'MDY'. */
  function parseDate(str, order = 'DMY') {
    if (!str) return null;
    const s = String(str).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return isoDate(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    if (!m) return null;
    let a = +m[1], b = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    const [d, mo] = order === 'MDY' ? [b, a] : [a, b];
    return isoDate(y, mo, d);
  }
  function weekday(iso) { return new Date(iso + 'T12:00:00').getDay(); } // 0 = Sunday

  function fmtDate(iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
    return new Date(iso + 'T12:00:00').toLocaleDateString('en-NZ', opts);
  }
  function fmtMoney(amount, currency = 'NZD') {
    try {
      return new Intl.NumberFormat('en-NZ', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
        .format(amount) + (currency === 'NZD' ? '' : '');
    } catch (e) { return `${currency} ${Number(amount).toFixed(2)}`; }
  }

  const STATUS = {
    held: { label: 'Held', charged: true },
    student_missed: { label: 'Student missed', charged: false },
    teacher_cancelled: { label: 'I cancelled', charged: false },
    rescheduled: { label: 'Rescheduled', charged: false },
  };

  /* Payments cover the oldest charged lessons first, like a paper timesheet. */
  function ledger(student, lessons, payments) {
    const mine = lessons.filter(l => l.studentId === student.id)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
    const pending = payments.filter(p => p.studentId === student.id && p.confirmed === false);
    const pays = payments.filter(p => p.studentId === student.id && p.confirmed !== false)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
    const charged = mine.filter(l => l.charged);
    const totalCharged = round(charged.reduce((s, l) => s + Number(l.price || 0), 0));
    const totalPaid = round(pays.reduce((s, p) => s + Number(p.amount || 0), 0));

    const coverage = {};
    let pi = 0, left = pays.length ? Number(pays[0].amount) : 0;
    for (const l of charged) {
      let need = Number(l.price || 0);
      let lastPay = null;
      while (need > 0.0001 && pi < pays.length) {
        const take = Math.min(need, left);
        need -= take; left -= take; lastPay = pays[pi];
        if (left <= 0.0001) { pi++; left = pi < pays.length ? Number(pays[pi].amount) : 0; }
      }
      if (need <= 0.0001) coverage[l.id] = { state: 'paid', paidOn: lastPay ? lastPay.date : null };
      else if (need < Number(l.price || 0)) coverage[l.id] = { state: 'part', paidOn: lastPay.date, missing: round(need) };
      else coverage[l.id] = { state: 'unpaid' };
    }
    const unpaid = charged.filter(l => coverage[l.id].state !== 'paid');
    return {
      lessons: mine, payments: pays, charged, coverage, unpaid,
      totalCharged, totalPaid, balance: round(totalCharged - totalPaid),
      lastPayment: pays.length ? pays[pays.length - 1] : null,
      pending, totalPending: round(pending.reduce((s, p) => s + Number(p.amount || 0), 0)),
    };
  }
  const round = n => Math.round(n * 100) / 100;

  function summaryText(student, L) {
    const cur = student.currency || 'NZD';
    const lines = [`Hi ${student.name}! Here's your lesson summary 😊`, ''];
    if (L.unpaid.length) {
      lines.push(`Lessons not paid yet (${L.unpaid.length}):`);
      for (const l of L.unpaid) {
        const c = L.coverage[l.id];
        const due = c.state === 'part' ? c.missing : l.price;
        lines.push(`${fmtDate(l.date)} — ${fmtMoney(due, cur)} ${cur} left`);
      }
      lines.push('');
    }
    if (L.lastPayment) lines.push(`Last payment: ${fmtMoney(L.lastPayment.amount, cur)} on ${fmtDate(L.lastPayment.date, { day: 'numeric', month: 'short' })}`);
    if (L.balance > 0) lines.push(`Balance due: ${fmtMoney(L.balance, cur)} ${cur}`);
    else if (L.balance < 0) lines.push(`You have ${fmtMoney(-L.balance, cur)} ${cur} in credit.`);
    else lines.push('All paid up, thank you! 🙌');
    return lines.join('\n');
  }

  /* ---------- CSV ---------- */
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim() !== ''));
  }
  const csvCell = v => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const toCSV = rows => rows.map(r => r.map(csvCell).join(',')).join('\n');

  /* Timesheet like: Date,Paid,Date paid,Amount — each row is a held lesson;
     a row with an Amount records a payment made on "Date paid". */
  function parseTimesheet(text, order = 'DMY') {
    const rows = parseCSV(text);
    if (!rows.length) return { lessons: [], payments: [], issues: [], skipped: 0 };
    const head = rows[0].map(h => h.trim().toLowerCase());
    const hasHead = head.includes('date');
    if (hasHead && head.includes('student') && head.includes('type')) {
      throw new Error('This is a Lesson Log report. Choose the original timesheet, or restore a JSON backup.');
    }
    const iDate = hasHead ? head.indexOf('date') : 0;
    const iPaid = hasHead ? head.indexOf('paid') : 1;
    const iPaidOn = hasHead ? head.findIndex(h => h.includes('date paid') || h === 'paid on') : 2;
    const iAmt = hasHead ? head.findIndex(h => h === 'amount') : 3;
    const lessons = [], payments = [], issues = []; let skipped = 0;
    for (const [i, r] of rows.entries()) {
      if (hasHead && i === 0) continue;
      const d = parseDate(r[iDate], order);
      if (!d) { skipped++; continue; }
      const rawAmt = iAmt >= 0 ? String(r[iAmt] || '').trim() : '';
      const amt = parseAmount(rawAmt);
      const paidOn = iPaidOn >= 0 ? parseDate(r[iPaidOn], order) : null;
      const flag = String(r[iPaid] || '').trim().toLowerCase();
      const unpaid = /^(no|n|false|0|unpaid|not paid)$/.test(flag);
      const rawPaidOn = String(r[iPaidOn] || '').trim();
      // A timesheet writes the transfer amount on one row only; the other lessons it covered just say
      // "Yes" and the date paid. Those rows are lessons, already covered by that transfer.
      if (rawAmt) {
        if (Number.isFinite(amt) && amt > 0 && paidOn && !unpaid) payments.push({ date: paidOn, amount: amt });
        else { issues.push({ row: i + 1, date: d }); continue; }
      } else if ((rawPaidOn && !paidOn) || (unpaid && rawPaidOn) || (flag && !unpaid && !rawPaidOn)) {
        issues.push({ row: i + 1, date: d });
        continue;
      }
      lessons.push({ date: d });
    }
    return { lessons, payments, skipped, issues };
  }

  /* "150", "$1,234.50", "1.234,50", "25,50" → number; NaN if unclear. */
  function parseAmount(raw) {
    let s = String(raw).replace(/[^\d.,-]/g, '');
    if (!s) return NaN;
    const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
      const dec = lastDot > lastComma ? '.' : ',';
      s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
    } else if (lastComma >= 0) {
      const tail = s.length - lastComma - 1;
      s = (tail === 3 && s.indexOf(',') === lastComma) ? s.replace(',', '') : s.replace(',', '.');
    }
    if ((s.match(/\./g) || []).length > 1) return NaN;
    return Number(s);
  }

  /* ---------- WhatsApp chat export ---------- */
  const LINK_RE = /(meet\.google\.com|zoom\.us\/|teams\.microsoft\.com|teams\.live\.com|whereby\.com|preply\.com)/i;
  // Words that suggest the lesson may not have happened that day (English, Spanish, Portuguese).
  const CANCEL_RE = /(fell asleep|overslept|couldn'?t|can'?t make|won'?t be able|not be able|cancel|resched|another day|skip (this|class|today)|missed you|sick|no puedo|no podr[eé]|cancela|n[ãa]o (vou )?consigo|adormec)/i;
  // Android: "11/06/2026, 5:31 pm - Name: text"   iOS: "[11/06/2026, 5:31:00 PM] Name: text"
  const LINE_RE = /^‎?\[?(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4}),?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[ \s]?[ap]\.?\s?m\.?)?\]?\s*(?:-\s*)?([^:]{1,60}):\s?(.*)$/i;

  // Messages copied (not exported) on Android: "[10:05 am, 30/11/2026] Name: text"
  const LINE_RE_TIME_FIRST = /^‎?\[\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[ \s]?[ap]\.?\s?m\.?)?,\s*(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\]\s*([^:]{1,60}):\s?(.*)$/i;

  /* ---------- Payment receipts (text pasted, or read from a screenshot) ---------- */
  const MONTHS = { jan: 1, ene: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8,
    sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12, dic: 12 };
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function parseReceipt(text, students = [], order = 'DMY') {
    const t = String(text || '').replace(/ /g, ' ');
    const lines = t.split(/\r?\n/);
    // Amounts on a line with (or right after) a word like "amount"/"valor"/"total" win; otherwise only a single amount is trusted.
    const KEY = /(amount|monto|valor|total|importe|transferred|you sent|you paid|paid|received|recebido|enviado|pagado)/i;
    const keyed = [];
    lines.forEach((ln, i) => {
      if (KEY.test(ln)) {
        for (const seg of [ln, lines[i + 1] || '']) {
          const mm = seg.match(/(?:NZ\$|R\$|US\$|A\$|\$|NZD|BRL|USD|AUD)\s?(\d[\d.,]*)/i);
          if (mm) { const v = parseAmount(mm[1]); if (v > 0) { keyed.push(v); break; } }
        }
      }
    });
    // Amounts: prefer ones written with a currency sign or code.
    const amounts = [];
    const re = /(NZ\$|R\$|US\$|A\$|AU\$|\$|NZD|BRL|USD|AUD|CLP)\s?(-?\d[\d.,]*)|(-?\d[\d.,]*)\s?(NZD|BRL|USD|AUD|reais)\b/gi;
    let m;
    while ((m = re.exec(t))) {
      const sym = (m[1] || m[4] || '').toUpperCase();
      const val = parseAmount(m[2] || m[3]);
      if (!(val > 0) || val > 1e7) continue;
      const currency = /R\$|BRL|REAIS/.test(sym) ? 'BRL' : /US/.test(sym) ? 'USD' : /^A|AUD/.test(sym) ? 'AUD' : /CLP/.test(sym) ? 'CLP' : /NZ/.test(sym) ? 'NZD' : null;
      if (!amounts.some(a => a.amount === val && a.currency === currency)) amounts.push({ amount: val, currency });
    }
    // Dates: 30/11/2026, 13 Jun 2026, Sat 13 Jun 2026, Jun 13, 2026, 13 de junho de 2026
    let date = null;
    const d1 = t.match(/\b(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\b/);
    if (d1) date = parseDate(d1[1], order);
    if (!date) {
      const d2 = t.match(/\b(\d{1,2})(?:\s+de)?\s+([A-Za-zçÇ]{3,})\.?(?:\s+de)?\s+(\d{4})\b/);
      const d3 = t.match(/\b([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
      if (d2 && MONTHS[norm(d2[2]).slice(0, 3)]) date = isoDate(+d2[3], MONTHS[norm(d2[2]).slice(0, 3)], +d2[1]);
      else if (d3 && MONTHS[norm(d3[1]).slice(0, 3)]) date = isoDate(+d3[3], MONTHS[norm(d3[1]).slice(0, 3)], +d3[2]);
    }
    // Who paid: a student's name or "payer names" / account numbers — ignoring the recipient part ("To:", "Para:").
    const RECIP = /^\s*(to|para|recipient|payee|destinatario|destinat[aá]rio|beneficiario|benefici[aá]rio)\b/i;
    const LABEL = /^\s*[A-Za-zÀ-ÿ ]{2,25}:\s*/;
    const kept = []; let skip = 0;
    for (const ln of lines) {
      if (RECIP.test(ln)) { skip = /:\s*\S/.test(ln) ? 0 : 3; continue; }
      if (skip > 0 && !(LABEL.test(ln) && !RECIP.test(ln))) { if (ln.trim()) skip--; continue; }
      skip = 0; kept.push(ln);
    }
    const st = kept.join('\n');
    const nt = norm(st), digits = st.replace(/\D/g, '');
    const hits = new Map();
    for (const s of students) {
      const terms = [s.name, ...String(s.payerNames || '').split(/[,;\n]/)].map(x => x.trim()).filter(Boolean);
      for (const term of terms) {
        const td = term.replace(/\D/g, '');
        let hit = false;
        if (td.length >= 6 && td.length >= term.replace(/\s/g, '').length - 4) hit = digits.includes(td);
        else if (norm(term).length >= 3) hit = new RegExp('(^|[^a-z])' + norm(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z])').test(nt);
        if (hit && (!hits.has(s.id) || term.length > hits.get(s.id).length)) hits.set(s.id, term);
      }
    }
    const one = hits.size === 1 ? [...hits.entries()][0] : null; // two different students found → let her choose
    let amount = null, currency = null;
    const uniqKeyed = [...new Set(keyed)];
    if (uniqKeyed.length === 1) amount = uniqKeyed[0];
    else if (amounts.length === 1) amount = amounts[0].amount;
    if (amount != null) {
      const matching = amounts.filter(x => x.amount === amount);
      if (matching.length === 1) currency = matching[0].currency;
      else amount = null;
    }
    return { amounts, amount, currency, date,
      studentId: one ? one[0] : null, matched: one ? one[1] : null, candidates: [...hits.keys()] };
  }

  function detectOrder(parts) {
    let dmy = false, mdy = false;
    for (const [a, b] of parts) { if (a > 12) dmy = true; if (b > 12) mdy = true; }
    if (dmy && !mdy) return 'DMY';
    if (mdy && !dmy) return 'MDY';
    return null;
  }

  function parseWhatsApp(text, order) {
    const lines = text.split(/\r?\n/);
    const raw = [];
    for (const line of lines) {
      const m = line.match(LINE_RE);
      const t = !m && line.match(LINE_RE_TIME_FIRST);
      if (m) raw.push({ a: +m[1], b: +m[2], y: +m[3], who: m[4].trim(), msg: m[5] });
      else if (t) raw.push({ a: +t[1], b: +t[2], y: +t[3], who: t[4].trim(), msg: t[5] });
      else if (raw.length) raw[raw.length - 1].msg += '\n' + line;
    }
    const detected = detectOrder(raw.map(r => [r.a, r.b]));
    const use = order || detected || 'DMY';
    const days = new Map();
    for (const r of raw) {
      let y = r.y < 100 ? r.y + 2000 : r.y;
      const [d, mo] = use === 'MDY' ? [r.b, r.a] : [r.a, r.b];
      const iso = isoDate(y, mo, d);
      if (!iso) continue;
      if (/end-to-end encrypted|security code|is a contact/i.test(r.msg)) continue;
      const day = days.get(iso) || { date: iso, messages: 0, link: false, doubt: false, people: new Set(), linkSenders: new Set(), evidence: [] };
      day.messages++;
      day.people.add(r.who);
      const link = LINK_RE.test(r.msg);
      const uncertain = CANCEL_RE.test(r.msg) || /\b(tomorrow|next week|amanhã|amanha|mañana|semana que vem)\b/iu.test(r.msg);
      if (link) { day.link = true; day.linkSenders.add(r.who); }
      if (uncertain) day.doubt = true;
      if (link || uncertain) day.evidence.push(r.who + ': ' + r.msg.slice(0, 160));
      days.set(iso, day);
    }
    const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map(d => ({ ...d, people: d.people.size, linkSenders: [...d.linkSenders] }));
    return { days: list, order: use, detected, lines: raw.length };
  }

  function uid() {
    return (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  }

  function validateBackup(file) {
    if (!file || file.app !== 'lesson-log' || !file.data) return 'Choose a Lesson Log JSON backup.';
    if (file.version !== 1) return 'This backup version is not supported.';
    const d = file.data;
    for (const name of ['students', 'lessons', 'payments', 'meta']) {
      if (name === 'meta' && d.meta === undefined) continue;
      if (!Array.isArray(d[name])) return `Missing or invalid ${name} list.`;
      const ids = new Set();
      for (const r of d[name]) {
        if (!r || typeof r.id !== 'string' || !/^[a-zA-Z0-9_.:-]+$/.test(r.id) || ids.has(r.id))
          return `Invalid or repeated ID in ${name}.`;
        ids.add(r.id);
      }
    }
    const money = n => (typeof n === 'number' || (typeof n === 'string' && n.trim() !== '')) && Number.isFinite(Number(n)) && Number(n) >= 0;
    const validDate = s => typeof s === 'string' && parseDate(s) === s;
    const students = new Set(d.students.map(s => s.id));
    for (const s of d.students) {
      if (typeof s.name !== 'string' || !s.name.trim() || !money(s.rate) || !/^[A-Z]{3}$/.test(s.currency) ||
          !Array.isArray(s.days) || !s.days.every(i => Number.isInteger(i) && i >= 0 && i <= 6)) return 'A student has invalid details.';
    }
    for (const l of d.lessons) {
      if (!students.has(l.studentId)) return 'A lesson has no matching student.';
      if (!validDate(l.date) || !Object.hasOwn(STATUS, l.status) || typeof l.charged !== 'boolean' || !money(l.price))
        return 'A lesson has an invalid date, status or price.';
    }
    for (const p of d.payments) {
      if (!students.has(p.studentId)) return 'A payment has no matching student.';
      if (!validDate(p.date) || !money(p.amount) || Number(p.amount) <= 0 ||
          (p.confirmed !== undefined && typeof p.confirmed !== 'boolean')) return 'A payment has an invalid date, status or amount.';
    }
    const lastBackup = (d.meta || []).find(m => m.id === 'lastBackup');
    if (lastBackup && (typeof lastBackup.value !== 'string' || !Number.isFinite(Date.parse(lastBackup.value)))) return 'Invalid last backup date.';
    return '';
  }

  const api = { parseDate, isoDate, todayISO, weekday, fmtDate, fmtMoney, STATUS, ledger, summaryText,
    parseCSV, toCSV, parseTimesheet, parseAmount, parseReceipt, parseWhatsApp, validateBackup, uid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(this);
