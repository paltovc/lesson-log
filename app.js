/* Lesson Log — UI. Data stays on this device (IndexedDB). */
(() => {
  const $ = s => document.querySelector(s);
  const L = window.Logic;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const state = { students: [], lessons: [], payments: [], meta: {}, tab: 'today', studentId: null };
  let lastChatText = '';

  /* ---------- data ---------- */
  async function load() {
    const [students, lessons, payments, meta] = await Promise.all(
      ['students', 'lessons', 'payments', 'meta'].map(s => DB.all(s)));
    state.students = students.sort((a, b) => a.name.localeCompare(b.name));
    state.lessons = lessons; state.payments = payments;
    state.meta = Object.fromEntries(meta.map(m => [m.id, m.value]));
  }
  async function setMeta(id, value) { state.meta[id] = value; await DB.put('meta', { id, value }); }
  async function save(store, obj) {
    obj.updatedAt = Date.now();
    if (!obj.createdAt) obj.createdAt = obj.updatedAt;
    await DB.put(store, obj);
    await load();
    askPersist();
  }
  async function remove(store, id) { await DB.del(store, id); await load(); }
  const student = id => state.students.find(s => s.id === id);

  let persistAsked = false;
  async function askPersist() {
    if (persistAsked || !navigator.storage || !navigator.storage.persist) return;
    persistAsked = true;
    try { if (!(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) { /* ignore */ }
  }

  /* ---------- helpers ---------- */
  function toast(msg, undo) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'Undo';
      b.onclick = () => { b.disabled = true; undo().catch(err => alert(err.message)); }; t.append(' ', b);
    }
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, undo ? 8000 : 2400);
  }
  function money(n, s) { return L.fmtMoney(n, (s && s.currency) || 'NZD'); }
  function balancePill(s) {
    const led = L.ledger(s, state.lessons, state.payments);
    if (led.balance > 0) return `<span class="amount owe">${money(led.balance, s)}</span>`;
    if (led.balance < 0) return `<span class="amount credit">+${money(-led.balance, s)}</span>`;
    return `<span class="pill ok">Paid up</span>`;
  }
  function statusPill(l) {
    const st = L.STATUS[l.status] || { label: l.status };
    const cls = l.status === 'held' ? '' : 'grey';
    return `<span class="pill ${cls}">${esc(st.label)}</span>`;
  }
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  /* ---------- dialog ---------- */
  function openSheet(html, onSubmit, onReady) {
    const dlg = $('#sheet'), form = $('#sheetForm');
    form.innerHTML = html;
    let saving = false;
    form.onsubmit = async e => {
      const btn = e.submitter;
      if (!btn || btn.value === 'cancel') return;
      e.preventDefault();
      if (saving) return;
      const data = Object.fromEntries(new FormData(form).entries());
      data._action = btn.value;
      saving = true;
      btn.disabled = true;
      try {
        const keepOpen = await onSubmit(data, form);
        if (!keepOpen) dlg.close();
        render();
      } catch (err) { alert(err.message || err); }
      finally { saving = false; btn.disabled = false; }
    };
    if (onReady) onReady(form);
    dlg.showModal();
  }
  const cancelBtn = '<button type="button" class="btn" data-close>Cancel</button>';

  /* ---------- forms ---------- */
  function studentForm(s) {
    const isNew = !s;
    s = s || { name: '', rate: state.meta.defaultRate || 25, currency: state.meta.defaultCurrency || 'NZD', days: [], note: '' };
    const dayBoxes = DAYS.map((d, i) => `<label><input type="checkbox" name="d${i}" ${s.days.includes(i) ? 'checked' : ''}>${d}</label>`).join('');
    openSheet(`
      <h2>${isNew ? 'New student' : 'Edit student'}</h2>
      <label class="field">Name<input name="name" required value="${esc(s.name)}" autocomplete="off"></label>
      <div class="row">
        <label class="field grow">Price per lesson<input name="rate" type="number" inputmode="decimal" step="0.01" min="0" required value="${esc(s.rate)}"></label>
        <label class="field" style="width:110px">Currency<select name="currency">
          ${['NZD', 'BRL', 'AUD', 'USD', 'EUR', 'GBP', 'CLP'].map(c => `<option ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}
        </select></label>
      </div>
      <p class="hint">Changing the price only affects lessons logged from now on.</p>
      <label class="field">Usual lesson days<div class="days">${dayBoxes}</div></label>
      <label class="field">Pays from (names or account numbers)<input name="payerNames" value="${esc(s.payerNames || '')}" placeholder="e.g. Patricio Vera, Sérgio, 01-0288-0363782"></label>
      <p class="hint">Separate with commas. Used to recognise who sent a transfer.</p>
      <label class="field">Notes<input name="note" value="${esc(s.note)}" placeholder="e.g. lesson time, Meet link"></label>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="save">Save</button></div>
      ${isNew ? '' : '<div class="btnrow" style="margin-top:10px"><button class="btn danger" value="delete" formnovalidate>Delete student</button></div>'}
    `, async d => {
      if (d._action === 'delete') {
        const n = state.lessons.filter(l => l.studentId === s.id).length;
        if (!confirm(`Delete ${s.name} and their ${n} lessons and payments? This can't be undone.`)) return true;
        await DB.batch({ del: {
          lessons: state.lessons.filter(l => l.studentId === s.id).map(l => l.id),
          payments: state.payments.filter(p => p.studentId === s.id).map(p => p.id),
          students: [s.id] } });
        await load();
        state.studentId = null; go('students');
        return;
      }
      const hasHistory = !isNew && (state.lessons.some(l => l.studentId === s.id) || state.payments.some(p => p.studentId === s.id));
      if (hasHistory && d.currency !== s.currency) {
        alert(`${s.name} already has lessons in ${s.currency}. To use another currency, add them again as a new student.`);
        return true;
      }
      if (!d.name.trim()) { alert('Enter a student name.'); return true; }
      const obj = { ...s, id: s.id || L.uid(), name: d.name.trim(), rate: Number(d.rate), currency: d.currency,
        days: DAYS.map((_, i) => i).filter(i => d['d' + i]), note: d.note.trim(), payerNames: d.payerNames.trim() };
      await save('students', obj);
      await setMeta('defaultRate', obj.rate); await setMeta('defaultCurrency', obj.currency);
      toast('Student saved');
    });
  }

  function lessonForm(s, l, presetDate) {
    const isNew = !l;
    l = l || { date: presetDate || L.todayISO(), status: 'held', charged: true, price: s.rate, note: '' };
    openSheet(`
      <h2>${isNew ? 'Log a lesson' : 'Edit lesson'} · ${esc(s.name)}</h2>
      <label class="field">Date<input name="date" type="date" required value="${esc(l.date)}"></label>
      <label class="field">What happened?<select name="status" id="stSel">
        ${Object.entries(L.STATUS).map(([k, v]) => `<option value="${k}" ${k === l.status ? 'selected' : ''}>${v.label}</option>`).join('')}
      </select></label>
      <label class="check"><input type="checkbox" name="charged" id="chg" ${l.charged ? 'checked' : ''}> Charge for this lesson</label>
      <label class="field">Price<input name="price" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(l.price)}"></label>
      <label class="field">Note<input name="note" value="${esc(l.note)}" placeholder="optional"></label>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="save">Save</button></div>
      ${isNew ? '' : '<div class="btnrow" style="margin-top:10px"><button class="btn danger" value="delete" formnovalidate>Delete lesson</button></div>'}
    `, async d => {
      if (d._action === 'delete') { if (confirm('Delete this lesson?')) await remove('lessons', l.id); return; }
      const dup = state.lessons.find(x => x.studentId === s.id && x.date === d.date && x.id !== l.id);
      if (dup && !confirm(`There is already a lesson on ${L.fmtDate(d.date)}. Add another one?`)) return true;
      await save('lessons', { ...l, id: l.id || L.uid(), studentId: s.id, date: d.date, status: d.status,
        charged: !!d.charged, price: Number(d.price || 0), note: d.note.trim() });
      toast('Lesson saved');
    }, form => {
      form.querySelector('#stSel').onchange = e => {
        form.querySelector('#chg').checked = !!(L.STATUS[e.target.value] || {}).charged;
      };
    });
  }

  /* s can be null when the student still has to be chosen (e.g. from a receipt). */
  function paymentForm(s, p, pre) {
    const isNew = !p;
    const led = s ? L.ledger(s, state.lessons, state.payments) : { balance: 0 };
    p = p || { date: L.todayISO(), amount: led.balance > 0 ? led.balance : '', method: state.meta.lastMethod || 'Bank transfer', note: '', confirmed: true };
    if (pre) p = { ...p, ...pre };
    const who = s && !pre ? esc(s.name) : '';
    const studentSel = (!s || pre) ? `<label class="field">Student<select name="sid" required>
        ${s ? '' : '<option value="">Choose…</option>'}${state.students.map(x => `<option value="${x.id}" ${s && x.id === s.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
      </select></label>` : '';
    openSheet(`
      <h2>${isNew ? 'Payment received' : 'Edit payment'}${who ? ' · ' + who : ''}</h2>
      ${pre && pre._info ? `<p class="hint" style="margin:0 0 12px">${pre._info}</p>` : ''}
      ${studentSel}
      <label class="field">Date received<input name="date" type="date" required value="${esc(p.date)}"></label>
      <label class="field"><span id="amountLabel">Amount${s ? ` (${esc(s.currency)})` : ''}</span><input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${esc(p.amount)}"></label>
      <label class="check"><input type="checkbox" name="confirmed" ${p.confirmed !== false ? 'checked' : ''}> I've checked it arrived in my account</label>
      <p class="hint">If not ticked, it shows as "to confirm" and isn't taken off the balance yet.</p>
      <label class="field">How<select name="method">
        ${['Bank transfer', 'Pix', 'Cash', 'Wise', 'PayPal', 'Other'].map(m => `<option ${m === p.method ? 'selected' : ''}>${m}</option>`).join('')}
      </select></label>
      <label class="field">Note<input name="note" value="${esc(p.note)}" placeholder="e.g. R$ amount received"></label>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="save">Save</button></div>
      ${isNew ? '' : '<div class="btnrow" style="margin-top:10px"><button class="btn danger" value="delete" formnovalidate>Delete payment</button></div>'}
    `, async d => {
      if (d._action === 'delete') { if (confirm('Delete this payment?')) await remove('payments', p.id); return; }
      const st = d.sid ? student(d.sid) : s;
      if (!st) { alert('Choose the student.'); return true; }
      const twin = isNew && state.payments.find(x => x.studentId === st.id && x.date === d.date && Number(x.amount) === Number(d.amount));
      if (twin && !confirm(`${st.name} already has a payment of ${money(d.amount, st)} on ${L.fmtDate(d.date)}. Save it again?`)) return true;
      const clean = { ...p }; delete clean._info;
      await save('payments', { ...clean, id: p.id || L.uid(), studentId: st.id, date: d.date, amount: Number(d.amount),
        method: d.method, note: d.note.trim(), confirmed: !!d.confirmed });
      await setMeta('lastMethod', d.method);
      toast('Payment saved');
    }, form => {
      if (!pre) return;
      const update = () => {
        const st = student(form.elements.sid.value);
        form.querySelector('#amountLabel').textContent = st ? `Amount to apply (${st.currency})` : 'Choose a student to enter the amount';
        const amount = form.elements.amount;
        amount.disabled = !st;
        amount.value = st && pre.receiptCurrency === st.currency ? pre.receiptAmount ?? '' : '';
      };
      form.elements.sid.onchange = update;
      update();
    });
  }

  function pickStudent(title, cb) {
    if (!state.students.length) { alert('Add a student first.'); return; }
    openSheet(`
      <h2>${esc(title)}</h2>
      <label class="field">Student<select name="sid">${state.students.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="ok">Next</button></div>
    `, d => { setTimeout(() => cb(student(d.sid)), 50); });
  }

  /* ---------- quick logging ---------- */
  const quickInFlight = new Set();
  async function quickLog(s, date, status) {
    const key = s.id + '|' + date;
    if (quickInFlight.has(key)) return;
    const existing = state.lessons.find(l => l.studentId === s.id && l.date === date);
    if (existing && existing.status === status) { lessonForm(s, existing); return; }
    quickInFlight.add(key);
    try {
      const now = Date.now();
      const change = await DB.quickLesson({ id: L.uid(), studentId: s.id, date, status, charged: L.STATUS[status].charged,
        price: s.rate, note: '', createdAt: now, updatedAt: now });
      await load(); render(); askPersist();
      if (!change) return;
      const fee = change.after.charged ? money(change.after.price, s) + ' charged' : 'No charge';
      toast(s.name + ' · ' + fee, async () => {
        const undone = await DB.undoQuick(change);
        await load(); render(); toast(undone ? 'Lesson change undone' : 'This lesson has since changed. Open it to edit.');
      });
    } catch (err) { alert(err.message || 'Could not save this lesson.'); }
    finally { quickInFlight.delete(key); }
  }
  function quickButtons(s, date) {
    const l = state.lessons.find(x => x.studentId === s.id && x.date === date);
    const b = (st, label) => `<button data-q="${st}" data-s="${s.id}" data-d="${date}" class="${l && l.status === st ? 'on' : ''}">${label}</button>`;
    return `<div class="quick">${b('held', 'Lesson held')}${b('student_missed', 'Student missed')}${b('teacher_cancelled', 'I cancelled')}</div>`;
  }

  /* ---------- views ---------- */
  function viewToday() {
    const today = L.todayISO();
    const wd = L.weekday(today);
    const scheduled = state.students.filter(s => (s.days || []).includes(wd));
    let html = `<p class="muted">${esc(L.fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>`;

    if (!state.students.length) {
      if (!Access.active()) return html + '<div class="card empty">Your lessons will appear here after activation.</div>';
      return html + `<div class="card empty">
        <p><b>Welcome!</b> Add your first student to start logging lessons and payments.</p>
        <button class="btn primary" data-act="addStudent">Add a student</button>
        <p class="small" style="margin-top:14px">Already keep a timesheet or WhatsApp chat? You can import it from <b>More</b>.</p></div>`;
    }

    html += `<div class="card"><h2>Today's lessons</h2>`;
    if (scheduled.length) {
      html += `<ul class="list">${scheduled.map(s => `<li><div class="row"><span class="grow name tap" data-open="${s.id}">${esc(s.name)}</span></div>
        <div style="margin-top:8px">${quickButtons(s, today)}</div></li>`).join('')}</ul>`;
    } else html += `<p class="muted">No students usually have lessons today.</p>`;
    html += `<button class="btn block" data-act="logOther" style="margin-top:8px">Log a lesson for someone else</button>
      <button class="btn block" data-act="receipt" style="margin-top:8px">Payment received (from a receipt)</button></div>`;

    const pend = state.payments.filter(p => p.confirmed === false && student(p.studentId));
    if (pend.length) {
      html += `<div class="card"><h2>Payments to confirm</h2><p class="hint" style="margin:0 0 6px">Check your bank, then confirm.</p>
        <ul class="list">${pend.map(p => { const s = student(p.studentId); return `<li class="row"><span class="grow"><span class="name">${esc(s.name)}</span>
        <span class="muted small"> · ${esc(L.fmtDate(p.date))}</span><br><span class="amount">${money(p.amount, s)}</span></span>
        <button class="btn primary" data-confirm="${p.id}">It arrived</button></li>`; }).join('')}</ul></div>`;
    }

    // Past 14 days of usual lesson days with nothing logged
    const missing = [];
    for (let i = 1; i <= 14; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const iso = L.isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
      for (const s of state.students) {
        if (!(s.days || []).includes(d.getDay())) continue;
        if (s.createdAt && iso < new Date(s.createdAt).toISOString().slice(0, 10)) continue;
        if (!state.lessons.some(l => l.studentId === s.id && l.date === iso)) missing.push({ s, iso });
      }
    }
    if (missing.length) {
      html += `<div class="card"><h2>Not logged yet</h2><p class="hint" style="margin:0 0 6px">Usual lesson days in the last two weeks with nothing recorded.</p>
        <ul class="list">${missing.slice(0, 12).map(({ s, iso }) => `<li><div class="row"><span class="grow"><span class="name">${esc(s.name)}</span>
        <span class="muted"> · ${esc(L.fmtDate(iso))}</span></span></div><div style="margin-top:8px">${quickButtons(s, iso)}</div></li>`).join('')}</ul></div>`;
    }

    const owing = state.students.map(s => ({ s, led: L.ledger(s, state.lessons, state.payments) })).filter(x => x.led.balance > 0);
    if (owing.length) {
      html += `<div class="card"><h2>Waiting for payment</h2><ul class="list">${owing.map(({ s, led }) => `
        <li class="tap row" data-open="${s.id}"><span class="grow"><span class="name">${esc(s.name)}</span>
        <span class="muted small"> · ${led.unpaid.length} lesson${led.unpaid.length === 1 ? '' : 's'}</span></span>
        <span class="amount owe">${money(led.balance, s)}</span></li>`).join('')}</ul></div>`;
    }
    return html;
  }

  function viewStudents() {
    let html = `<button class="btn primary block" data-act="addStudent" style="margin-bottom:12px">+ Add student</button>`;
    if (!state.students.length) return html + `<div class="empty">No students yet.</div>`;
    html += `<div class="card"><ul class="list">${state.students.map(s => `
      <li class="tap row" data-open="${s.id}"><span class="grow"><span class="name">${esc(s.name)}</span><br>
      <span class="muted small">${money(s.rate, s)} per lesson${(s.days || []).length ? ' · ' + s.days.map(d => DAYS[d]).join(', ') : ''}</span></span>
      ${balancePill(s)}</li>`).join('')}</ul></div>`;
    return html;
  }

  function viewStudent(s) {
    const led = L.ledger(s, state.lessons, state.payments);
    const held = led.lessons.filter(l => l.status === 'held').length;
    let html = `<div class="card">
      <div class="muted small">Balance</div>
      <div class="big ${led.balance > 0 ? 'owe' : led.balance < 0 ? 'credit' : ''}">${led.balance < 0 ? '+' : ''}${money(Math.abs(led.balance), s)}</div>
      <div class="muted small">${led.balance > 0 ? `${led.unpaid.length} lesson${led.unpaid.length === 1 ? '' : 's'} not paid yet` : led.balance < 0 ? 'in credit' : 'All paid up'}</div>
      <div class="stat small"><span class="muted">Lessons held</span><span>${held}</span></div>
      <div class="stat small"><span class="muted">Charged / Paid</span><span>${money(led.totalCharged, s)} / ${money(led.totalPaid, s)}</span></div>
      <div class="btnrow" style="margin-top:10px">
        <button class="btn primary" data-act="logLesson">Log lesson</button>
        <button class="btn" data-act="addPayment">Payment</button>
      </div>
      <div class="btnrow" style="margin-top:8px">
        <button class="btn" data-act="pasteChat">Check chat</button>
        <button class="btn" data-act="receiptFor">From receipt</button>
      </div>
      <div class="btnrow" style="margin-top:8px">
        <button class="btn" data-act="share">Send summary</button>
        <button class="btn" data-act="editStudent">Edit</button>
      </div>
      ${led.pending.length ? `<p class="small" style="margin:10px 0 0"><span class="pill warn">To confirm</span> ${money(led.totalPending, s)} not taken off yet.</p>` : ''}</div>`;

    html += `<div class="section-title">Lessons</div><div class="card">`;
    if (!led.lessons.length) html += `<p class="muted">No lessons yet.</p>`;
    else html += `<ul class="list">${[...led.lessons].reverse().map(l => {
      const c = led.coverage[l.id];
      const pay = !l.charged ? '<span class="pill grey">Not charged</span>'
        : c.state === 'paid' ? `<span class="pill ok">Paid${c.paidOn ? ' ' + esc(L.fmtDate(c.paidOn, { day: 'numeric', month: 'short' })) : ''}</span>`
        : c.state === 'part' ? `<span class="pill warn">${esc(money(c.missing, s))} left</span>` : `<span class="pill warn">Unpaid</span>`;
      return `<li class="tap" data-lesson="${l.id}"><div class="row"><span class="grow">${esc(L.fmtDate(l.date))}</span>${statusPill(l)}</div>
        <div class="row small" style="margin-top:4px"><span class="grow muted">${l.charged ? money(l.price, s) : ''}${l.note ? ' · ' + esc(l.note) : ''}</span>${pay}</div></li>`;
    }).join('')}</ul>`;
    html += `</div>`;

    html += `<div class="section-title">Payments</div><div class="card">`;
    const allPays = [...led.payments, ...led.pending].sort((a, b) => b.date.localeCompare(a.date));
    if (!allPays.length) html += `<p class="muted">No payments yet.</p>`;
    else html += `<ul class="list">${allPays.map(p => `<li class="tap row" data-payment="${p.id}">
      <span class="grow">${esc(L.fmtDate(p.date))}${p.confirmed === false ? ' <span class="pill warn">To confirm</span>' : ''}<br><span class="muted small">${esc(p.method || '')}${p.note ? ' · ' + esc(p.note) : ''}</span></span>
      <span class="amount ${p.confirmed === false ? '' : 'credit'}">${money(p.amount, s)}</span></li>`).join('')}</ul>`;
    html += `</div>`;
    return html;
  }

  function trialExpiry() {
    return new Date(Access.device.grant.until).toLocaleString('en-NZ', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Pacific/Auckland'
    }) + ' (New Zealand time)';
  }

  function accessCard() {
    const device = Access.device;
    if (!device) return '<div class="card"><h2>Device access</h2><p>Device storage is unavailable. Reopen the app to try again.</p></div>';
    if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !isStandalone()) {
      return '<div class="card"><h2>Activate on your Home Screen</h2><p>In Safari, tap Share → Add to Home Screen. Open Lesson Log from its icon to get your installation code.</p></div>';
    }
    const end = device.grant ? trialExpiry() : '';
    return `<div class="card"><h2>Device access</h2>
      <p>${Access.active() ? 'Your trial ends ' + esc(end) + '.' : end ? 'Your trial ended ' + esc(end) + '. Your records and exports are available.' : 'Send this installation code to the app owner to request one month of use.'}</p>
      <label class="field">Installation code<input readonly id="deviceCode" value="${esc(device.code.match(/.{4}/g).join('-'))}"></label>
      <div class="btnrow"><button class="btn" data-act="copyCode">Copy code</button>
      <button class="btn primary" data-act="checkAccess">Check activation</button></div>
      <p class="small">After the owner approves this device, tap Check activation while online. You can then use your trial offline.</p></div>`;
  }

  function viewMore() {
    const lb = state.meta.lastBackup;
    return `${accessCard()}
      <div class="card"><h2>Backup</h2>
        <p class="muted small">For a local backup, choose Save to Files → On My iPhone. Keep the JSON file to restore your records.</p>
        <p class="small">Last backup export: <b>${lb ? esc(new Date(lb).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })) : 'never'}</b></p>
        <div class="btnrow"><button class="btn primary" data-act="backup">Save backup</button><button class="btn" data-act="restore">Restore</button></div>
      </div>
      <div class="card"><h2>Import</h2>
        <p class="muted small">Bring in records you already have.</p>
        <button class="btn block" data-act="importSheet" style="margin-bottom:8px">From a timesheet (CSV)</button>
        <button class="btn block" data-act="importChat">From a WhatsApp chat</button>
        <p class="hint" style="margin:8px 0 0">WhatsApp: open the chat › contact name › Export chat › Without media, save the file, then choose it here. The app suggests the days you sent a lesson link; you confirm each one.</p>
      </div>
      <div class="card"><h2>Export</h2>
        <button class="btn block" data-act="exportCsv">Lessons and payments as CSV (Excel / Sheets)</button>
      </div>
      <div class="card"><h2>Install on your phone</h2>
        <p class="small">${isStandalone() ? '✓ Installed. Open it from your home screen.' :
          'iPhone: open this page in <b>Safari</b> › Share button › <b>Add to Home Screen</b>. Android: Chrome menu › <b>Install app</b>. Always open it from the home screen icon, so your records stay in one place.'}</p>
      </div>
      <p class="muted small" style="text-align:center">Lesson Log · works offline · no account needed</p>
      <input type="file" id="fileIn" hidden>`;
  }

  /* ---------- import / export ---------- */
  function pickFile(accept) {
    return new Promise(resolve => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = accept;
      inp.onchange = () => resolve(inp.files[0] || null);
      inp.click();
    });
  }
  async function readFileText(file) {
    if (/\.zip$/i.test(file.name)) throw new Error('This is a .zip file. Open it first (tap it in Files) and choose the .txt chat file inside.');
    return file.text();
  }
  async function shareOrDownload(name, text, type) {
    const file = new File([text], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return true;
  }
  async function doBackup() {
    const data = await DB.dump();
    const text = JSON.stringify({ app: 'lesson-log', version: 1, savedAt: new Date().toISOString(), data }, null, 1);
    const ok = await shareOrDownload(`lesson-log-backup-${L.todayISO()}.json`, text, 'application/json');
    if (ok) { await setMeta('lastBackup', new Date().toISOString()); toast('Backup file created. Keep it somewhere safe.'); render(); }
  }
  async function doRestore() {
    const f = await pickFile('.json,application/json'); if (!f) return;
    let parsed;
    try { parsed = JSON.parse(await f.text()); } catch (e) { alert('That file is not a Lesson Log backup.'); return; }
    const problem = L.validateBackup(parsed);
    if (problem) { alert(problem + ' Your current records are safe.'); return; }
    const d = parsed.data;
    const counts = x => `${x.students.length} students, ${x.lessons.length} lessons, ${x.payments.length} payments`;
    openSheet(`<h2>Restore backup?</h2>
      <p><b>On this iPhone now</b><br>${counts(state)}</p>
      <p><b>In this backup</b><br>${counts(d)}</p>
      <p>Restoring replaces all current records.</p>
      <button type="button" class="btn block" id="beforeRestore">Save current backup</button>
      <div class="btnrow">${cancelBtn}<button class="btn danger" value="restore">Replace with backup</button></div>`, async () => {
      await DB.replaceAll(d); await load(); toast('Backup restored'); go('students');
    }, form => { form.querySelector('#beforeRestore').onclick = () => doBackup().catch(err => alert(err.message)); });
  }
  async function doExportCsv() {
    const rows = [['Student', 'Type', 'Date', 'Status', 'Charged', 'Amount', 'Currency', 'Paid on', 'Method', 'Note']];
    for (const s of state.students) {
      const led = L.ledger(s, state.lessons, state.payments);
      for (const l of led.lessons) {
        const c = led.coverage[l.id];
        rows.push([s.name, 'Lesson', l.date, (L.STATUS[l.status] || {}).label || l.status, l.charged ? 'Yes' : 'No',
          l.charged ? l.price : '', s.currency, c && c.state === 'paid' ? c.paidOn : '', '', l.note || '']);
      }
      for (const p of [...led.payments, ...led.pending]) rows.push([s.name, 'Payment', p.date, p.confirmed === false ? 'To confirm' : 'Confirmed',
        '', p.amount, s.currency, '', p.method || '', p.note || '']);
    }
    await shareOrDownload(`lesson-log-${L.todayISO()}.csv`, L.toCSV(rows), 'text/csv');
  }

  function pickImport(title, accept, next) {
    if (!state.students.length) { alert('Add a student first.'); return; }
    openSheet(`<h2>${esc(title)}</h2><label class="field">Student<select name="sid" required>
      <option value="">Choose student</option>${state.students.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
      <label class="field">File<input type="file" name="source" accept="${accept}" required></label>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="review">Next</button></div>`, (d, form) => {
      const file = form.elements.source.files[0], s = student(d.sid);
      if (!file || !s) return true;
      setTimeout(() => next(s, file).catch(err => alert(err.message)), 0);
    });
  }
  function importSheet() {
    pickImport('Import a timesheet', '.csv,text/csv,text/plain', async (s, file) => {
      try {
        const res = L.parseTimesheet(await readFileText(file));
        if (!res.lessons.length && !res.issues.length) { alert('No lesson dates found. Use day/month/year.'); return; }
        const existing = state.payments.filter(p => p.studentId === s.id);
        const groups = new Map();
        for (const p of res.payments) {
          const key = p.date + '|' + p.amount;
          if (!groups.has(key)) groups.set(key, { ...p, rows: 0, existing: existing.filter(q => q.date === p.date && Number(q.amount) === p.amount).length });
          groups.get(key).rows++;
        }
        const transfers = [...groups.values()];
        const issueFields = res.issues.map((x, i) => `<label class="field">Row ${x.row} · ${esc(L.fmtDate(x.date))} · unclear payment
          <select name="issue${i}" required><option value="">Choose how to handle this row</option>
          <option value="skip">Skip this row for now</option><option value="lesson">Add lesson only — payment handled separately</option></select></label>`).join('');
        const transferFields = transfers.map((x, i) => {
          if (x.rows === 1 && !x.existing) return '';
          const max = x.rows;
          return `<label class="field">${esc(L.fmtDate(x.date))} · ${esc(money(x.amount, s))} · ${x.rows} CSV row(s), ${x.existing} matching on phone
            <select name="pay${i}" required>${!x.existing ? '<option value="">How many separate transfers should be added?</option>' : ''}
            ${Array.from({ length: max + 1 }, (_, n) => `<option value="${n}">${n ? 'Add ' + n + (n === 1 ? ' transfer' : ' separate transfers') : 'Add none'}</option>`).join('')}</select></label>`;
        }).join('');
        openSheet(`<h2>Review timesheet · ${esc(s.name)}</h2><p>Dates use day/month/year. New lessons are charged at ${esc(money(s.rate, s))} each.</p>
          ${res.skipped ? `<p>${res.skipped} row(s) have no readable lesson date and will be skipped.</p>` : ''}
          ${issueFields}${transferFields}<div class="btnrow">${cancelBtn}<button class="btn primary" value="review">Review totals</button></div>`,
          async d => {
            await load();
            const dates = new Set(state.lessons.filter(l => l.studentId === s.id).map(l => l.date));
            const chosen = res.lessons.concat(res.issues.filter((_, i) => d['issue' + i] === 'lesson'));
            const now = Date.now(), lessons = [], payments = [];
            for (const { date } of chosen) {
              if (dates.has(date)) continue;
              dates.add(date);
              lessons.push({ id: L.uid(), studentId: s.id, date, status: 'held', charged: true, price: s.rate, note: 'imported', createdAt: now + lessons.length });
            }
            for (const [i, x] of transfers.entries()) {
              const matches = state.payments.filter(p => p.studentId === s.id && p.date === x.date && Number(p.amount) === x.amount);
              if (matches.length !== x.existing) { alert('Payments changed while reviewing. Open the timesheet again.'); return; }
              const n = Number(d['pay' + i] ?? 1);
              for (let j = 0; j < n; j++) payments.push({ id: L.uid(), studentId: s.id, date: x.date, amount: x.amount,
                confirmed: true, method: 'Bank transfer', note: 'imported', createdAt: now + payments.length });
            }
            const next = L.ledger(s, state.lessons.concat(lessons), state.payments.concat(payments));
            const balance = money(Math.abs(next.balance), s) + (next.balance < 0 ? ' in credit' : ' due');
            if (!confirm(`Import for ${s.name}?\n${lessons.length} new lessons · ${payments.length} new payments\nBalance after import: ${balance}`)) return true;
            await DB.importRecords(s.id, lessons, payments, transfers);
            await load(); askPersist(); state.studentId = s.id; go('student'); toast('Timesheet imported');
          });
      } catch (err) { alert(err.message || 'The timesheet could not be read.'); }
    });
  }

  function importChat() {
    pickImport('Import a WhatsApp chat', '.txt,text/plain', async (s, f) => {
      let res;
      try { lastChatText = await readFileText(f); res = L.parseWhatsApp(lastChatText); } catch (e) { alert(e.message); return; }
      if (!res.days.length) { alert("Couldn't read that chat. Export it from WhatsApp with \"Without media\" and choose the .txt file."); return; }
      showChatDays(s, res);
    });
  }
  function showChatDays(s, res) {
    const have = new Set(state.lessons.filter(l => l.studentId === s.id).map(l => l.date));
    const days = res.days.filter(d => !have.has(d.date));
    const item = d => {
      const why = d.link ? (d.doubt ? 'Check the date or cancellation' : 'Lesson link in chat')
        : `${d.messages} message${d.messages === 1 ? '' : 's'}`;
      return `<li><input type="checkbox" name="k_${d.date}" id="k_${d.date}">
        <label for="k_${d.date}" class="grow">${esc(L.fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}
        <br><span class="muted small">${esc(why)}</span>${d.evidence.length ? `<br><small>${d.evidence.map(esc).join('<br>')}</small>` : ''}</label></li>`;
    };
    const linkDays = days.filter(d => d.link), otherDays = days.filter(d => !d.link);
    const items = (linkDays.length ? linkDays.map(item).join('') : '<li class="muted">No lesson links found in new days.</li>');
    const others = otherDays.length ? `<details style="margin-top:10px"><summary class="muted">Other days with messages (${otherDays.length})</summary>
      <ul class="list import-list">${otherDays.map(item).join('')}</ul></details>` : '';
    openSheet(`
      <h2>Which days had a lesson?</h2>
      <label class="field">Your name in this chat<select id="chatSender"><option value="">Select days myself</option>
        ${[...new Set(linkDays.flatMap(d => d.linkSenders))].map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label>
      <p class="hint" style="margin:0 0 8px">Choose your name to tick days when you sent a link. Review them before adding charges. Dates read as ${res.order === 'MDY' ? 'month/day' : 'day/month'}.</p>
      <label class="check"><input type="checkbox" name="swap"> Dates look wrong? Read them as ${res.order === 'MDY' ? 'day/month' : 'month/day'}</label>
      ${days.length ? `<ul class="list import-list">${items}</ul>${others}` : '<p class="muted">Every day in this chat is already logged.</p>'}
      <div class="btnrow" style="margin-top:12px">${cancelBtn}<button class="btn primary" value="save">Add ticked lessons</button></div>
    `, async d => {
      if (d.swap) { setTimeout(() => showChatDays(s, { ...L.parseWhatsApp(lastChatText, res.order === 'MDY' ? 'DMY' : 'MDY'), detected: 'manual' }), 50); return; }
      const picked = Object.keys(d).filter(k => k.startsWith('k_')).map(k => k.slice(2));
      const now = Date.now();
      const lessons = picked.map((date, i) => ({ id: L.uid(), studentId: s.id, date, status: 'held', charged: true, price: s.rate, note: 'from WhatsApp', createdAt: now + i, updatedAt: now }));
      await DB.importRecords(s.id, lessons, []);
      await load(); askPersist(); toast(`${picked.length} lessons added`); state.studentId = s.id; go('student');
    }, form => {
      form.querySelector('#chatSender').onchange = e => {
        for (const d of linkDays) form.elements['k_' + d.date].checked = !d.doubt && d.linkSenders.includes(e.target.value);
      };
    });
  }

  /* ---------- check a chat by pasting messages ---------- */
  function pasteChat(s) {
    openSheet(`
      <h2>Check lessons from chat · ${esc(s.name)}</h2>
      <p class="hint" style="margin:0 0 10px">In WhatsApp, press and hold a message › Select more › Copy. Then paste here.
        The app looks for days you sent a lesson link and messages about cancelling.</p>
      <label class="field">Messages<textarea name="txt" rows="8" required placeholder="[30/11/26, 6:01 pm] Kat: Here's our link…"></textarea></label>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="ok">Check</button></div>
    `, d => {
      lastChatText = d.txt;
      const res = L.parseWhatsApp(d.txt);
      if (!res.days.length) { alert("Couldn't find dates in that text. Copy the messages with WhatsApp's Copy option so the date and time are included."); return true; }
      setTimeout(() => showChatDays(s, res), 50);
    });
  }

  /* ---------- payments from a receipt ---------- */
  let ocrWorker = null;
  const scriptLoads = {};
  function loadScript(src) {
    if (!scriptLoads[src]) {
      scriptLoads[src] = new Promise((res, rej) => {
        const el = document.createElement('script'); el.src = src;
        el.onload = res;
        el.onerror = () => { el.remove(); delete scriptLoads[src]; rej(new Error('Could not load the reader')); };
        document.head.appendChild(el);
      });
    }
    return scriptLoads[src];
  }
  async function ocrImage(file) {
    await loadScript('vendor/ocr/tesseract.min.js');
    if (!ocrWorker) {
      ocrWorker = await window.Tesseract.createWorker('eng', 1, {
        workerPath: 'vendor/ocr/worker.min.js', corePath: 'vendor/ocr/core', langPath: 'vendor/ocr/lang', gzip: true,
        workerBlobURL: false });
    }
    let text = (await ocrWorker.recognize(await prepareImage(file))).data.text || '';
    // Large amount text at the top of receipts is easy to miss: read the top part again on its own.
    if (!L.parseReceipt(text).amounts.length) {
      for (const opt of [{ crop: 0.3, size: 900 }, { crop: 0.3, size: 600 }]) {
        const extra = (await ocrWorker.recognize(await prepareImage(file, opt))).data.text || '';
        if (L.parseReceipt(extra).amounts.length) { text = extra.trim() + '\n' + text; break; }
      }
    }
    return text;
  }
  /* Bank apps often use light text on dark backgrounds: make it dark-on-white, grey, high contrast. */
  async function prepareImage(file, { crop = 1, size = 1300 } = {}) {
    try {
      const bmp = await createImageBitmap(file);
      const srcH = Math.round(bmp.height * crop);
      // Phone screenshots are huge; big amount text is read best at about half size.
      const scale = Math.min(1.5, size / Math.max(bmp.width, srcH));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(srcH * scale);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; // rough downscaling breaks big digits
      g.drawImage(bmp, 0, 0, bmp.width, srcH, 0, 0, c.width, c.height);
      const img = g.getImageData(0, 0, c.width, c.height), px = img.data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 16) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      const dark = sum / (px.length / 16) < 128;
      for (let i = 0; i < px.length; i += 4) {
        let y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        if (dark) y = 255 - y;
        px[i] = px[i + 1] = px[i + 2] = y;
      }
      g.putImageData(img, 0, 0);
      return c;
    } catch (e) { return file; }
  }
  function readReceipt(preset) {
    openSheet(`
      <h2>Payment from a receipt</h2>
      <p class="hint" style="margin:0 0 10px"><b>Fastest on iPhone:</b> open the screenshot in Photos, press and hold the text › Select All › Copy, then paste below.
        Or choose the screenshot and the app will read it (this stays on your phone).</p>
      <label class="field">Receipt text<textarea name="txt" rows="6" placeholder="Paste the text from the transfer here"></textarea></label>
      <div class="btnrow" style="margin-bottom:12px"><button type="button" class="btn" id="pickImg">Choose screenshot</button></div>
      <p class="muted small" id="ocrStatus" hidden></p>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="ok">Read</button></div>
    `, d => {
      const txt = (d.txt || '').trim();
      if (!txt) { alert('Paste the receipt text or choose a screenshot first.'); return true; }
      const r = L.parseReceipt(txt, state.students);
      const mismatch = preset && r.studentId && preset.id !== r.studentId;
      const s = r.candidates.length > 1 || mismatch ? null : r.studentId ? student(r.studentId) : (preset || null);
      const info = [];
      if (mismatch) info.push(`You opened ${esc(preset.name)}’s record. The receipt matches a different student. Choose who should receive this payment.`);
      if (r.studentId) info.push(`Recognised <b>${esc(student(r.studentId).name)}</b> (found “${esc(r.matched)}”). Check it's right.`);
      else if (r.candidates.length > 1) info.push(`⚠️ More than one student matches (${r.candidates.map(id => esc(student(id).name)).join(', ')}): choose who paid.`);
      else info.push(`Couldn't tell who paid${preset ? `, so it's set to ${esc(preset.name)}` : ''}: check the student. Tip: add their bank name to the student's “Pays from”.`);
      if (!r.amount && r.amounts.length) info.push(`⚠️ Several amounts found (${r.amounts.slice(0, 5).map(a => a.amount).join(', ')}): type the one received.`);
      else if (!r.amount) info.push('No amount found: type it in.');
      if (!r.date) info.push('No date found: enter the date you received it.');
      if (r.currency && s && r.currency !== s.currency) info.push(`⚠️ The receipt looks like ${r.currency} but ${esc(s.name)} pays in ${esc(s.currency)}. Enter the amount in ${esc(s.currency)}.`);
      if (r.amount != null) info.push(`Receipt amount: <b>${esc(r.currency || 'currency unclear')} ${esc(r.amount)}</b>. Enter the amount credited in the student's currency.`);
      setTimeout(() => paymentForm(s, null, { _info: info.join('<br>'), receiptAmount: r.amount, receiptCurrency: r.currency, amount: '', date: r.date || '',
        confirmed: false, note: 'from receipt', method: r.currency === 'BRL' ? 'Pix' : (state.meta.lastMethod || 'Bank transfer') }), 50);
    }, form => {
      form.querySelector('#pickImg').onclick = async () => {
        const f = await pickFile('image/*'); if (!f) return;
        const st = form.querySelector('#ocrStatus');
        st.hidden = false; st.textContent = 'Reading the screenshot… (the first time takes a few seconds)';
        try {
          const text = await ocrImage(f);
          form.querySelector('textarea[name=txt]').value = text.trim();
          st.textContent = text.trim() ? 'Done. Check the text, then tap Read.' : 'No text found in that image. Try copying the text instead.';
        } catch (e) { st.textContent = 'Could not read the image here. Copy the text from Photos instead.'; }
      };
    });
  }

  async function shareSummary(s) {
    const text = L.summaryText(s, L.ledger(s, state.lessons, state.payments));
    openSheet(`<h2>Summary for ${esc(s.name)}</h2><p style="white-space:pre-line">${esc(text)}</p>
      <div class="btnrow">${cancelBtn}<button class="btn primary" value="share">Share summary</button></div>`, async () => {
      if (navigator.share) {
        try { await navigator.share({ text }); } catch (err) { if (err.name !== 'AbortError') throw err; }
      } else {
        await navigator.clipboard.writeText(text); toast('Summary copied. Paste it into the student’s chat.');
      }
    });
  }

  /* ---------- banner ---------- */
  function renderBanner() {
    const b = $('#banner');
    const hasData = state.lessons.length + state.payments.length > 0;
    const lb = state.meta.lastBackup ? new Date(state.meta.lastBackup) : null;
    const old = !lb || (Date.now() - lb.getTime()) > 14 * 864e5;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (!isStandalone() && ios && !state.meta.hideInstall) {
      b.innerHTML = `<b>Install this app:</b> tap the Share button in Safari, then <b>Add to Home Screen</b>. Records you save in the browser stay in the browser, so install it first.
        <div class="btnrow"><button class="btn" data-act="hideInstall">Got it</button></div>`;
      b.hidden = false;
    } else if (hasData && old && state.tab !== 'more') {
      b.innerHTML = `${lb ? "It's been a while since your last backup." : "You haven't saved a backup yet. Your records only live on this phone."}
        <div class="btnrow"><button class="btn primary" data-act="backup">Save backup</button></div>`;
      b.hidden = false;
    } else b.hidden = true;
  }

  /* ---------- navigation ---------- */
  function go(tab) { state.tab = tab; render(); window.scrollTo(0, 0); }
  function render() {
    const s = state.studentId && student(state.studentId);
    if (state.tab === 'student' && !s) state.tab = 'students';
    const titles = { today: 'Today', students: 'Students', more: 'More', student: s ? s.name : '' };
    $('#title').textContent = titles[state.tab];
    $('#backBtn').hidden = state.tab !== 'student';
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected',
      String(b.dataset.tab === state.tab || (state.tab === 'student' && b.dataset.tab === 'students'))));
    const v = { today: viewToday, students: viewStudents, more: viewMore, student: () => viewStudent(s) }[state.tab];
    $('#view').innerHTML = v();
    const locked = !Access.active();
    const notice = $('#accessNotice');
    notice.hidden = !locked || state.tab === 'more';
    notice.innerHTML = locked ? `<b>${Access.device?.grant ? 'Trial ended' : 'Activation required'}</b> · Read-only access.
      <button class="btn" data-act="access">Device access</button>` : '';
    if (locked) {
      const editable = ['addStudent', 'editStudent', 'logLesson', 'logOther', 'addPayment', 'receipt', 'receiptFor',
        'pasteChat', 'importSheet', 'importChat', 'restore'];
      for (const b of document.querySelectorAll('#view button')) {
        if (b.hasAttribute('data-q') || b.hasAttribute('data-confirm') || editable.includes(b.dataset.act)) b.disabled = true;
      }
    }
    renderBanner();
  }

  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-tab],[data-act],[data-open],[data-q],[data-lesson],[data-payment],[data-close],[data-confirm],#backBtn');
    if (!t) return;
    if (t.hasAttribute('data-close')) return $('#sheet').close();
    if (t.dataset.confirm) {
      const p = state.payments.find(x => x.id === t.dataset.confirm);
      if (p && p.confirmed === false) {
        const st = student(p.studentId);
        openSheet(`<h2>Confirm payment</h2><p>${esc(st.name)} · ${esc(money(p.amount, st))} ${esc(st.currency)}</p>
          <label class="field">Date received in your account<input type="date" name="date" required value="${esc(p.date)}"></label>
          <div class="btnrow">${cancelBtn}<button class="btn primary" value="confirm">Confirm received</button></div>`, async d => {
          await save('payments', { ...p, confirmed: true, date: d.date }); toast('Payment confirmed');
        });
      }
      return;
    }
    const s = state.studentId && student(state.studentId);
    if (t.id === 'backBtn') return go('students');
    if (t.dataset.tab) { state.studentId = null; return go(t.dataset.tab); }
    if (t.dataset.open) { state.studentId = t.dataset.open; return go('student'); }
    if (!Access.active() && (t.dataset.lesson || t.dataset.payment)) {
      return toast('Read-only. Your lesson and payment details are shown here.');
    }
    if (t.dataset.q) return quickLog(student(t.dataset.s), t.dataset.d, t.dataset.q);
    if (t.dataset.lesson) return lessonForm(s, state.lessons.find(l => l.id === t.dataset.lesson));
    if (t.dataset.payment) return paymentForm(s, state.payments.find(p => p.id === t.dataset.payment));
    switch (t.dataset.act) {
      case 'access': return go('more');
      case 'copyCode': {
        const field = $('#deviceCode');
        try { await navigator.clipboard.writeText(field.value); toast('Installation code copied'); }
        catch { field.focus(); field.select(); toast('Select Copy to share this code'); }
        return;
      }
      case 'checkAccess': {
        t.disabled = true;
        try {
          const ok = await Access.sync(); render();
          toast(ok ? 'Trial active on this device' : 'No current activation found. Contact the app owner.');
        } catch { toast('Could not check activation. Try again when online.'); }
        finally { t.disabled = false; }
        return;
      }
      case 'addStudent': return studentForm();
      case 'editStudent': return studentForm(s);
      case 'logLesson': return lessonForm(s);
      case 'addPayment': return paymentForm(s);
      case 'share': return shareSummary(s);
      case 'pasteChat': return pasteChat(s);
      case 'receiptFor': return readReceipt(s);
      case 'receipt': return readReceipt(null);
      case 'logOther': return pickStudent('Log a lesson for…', st => lessonForm(st));
      case 'backup': return doBackup();
      case 'restore': return doRestore();
      case 'exportCsv': return doExportCsv();
      case 'importSheet': return importSheet();
      case 'importChat': return importChat();
      case 'hideInstall': await setMeta('hideInstall', true); return render();
    }
  });

  /* ---------- start ---------- */
  (async () => {
    try { await load(); } catch (e) {
      $('#view').innerHTML = `<div class="card">Storage is not available. If you are in a private browsing window, open the app normally.</div>`;
      return;
    }
    await Access.load().catch(() => {});
    render();
    const refresh = () => { if (!document.hidden) Promise.all([load(), Access.load().catch(() => {})]).then(render).catch(() => toast('Could not refresh records.')); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    let lastDay = L.todayISO();
    let lastAccess = Access.active();
    setInterval(() => {
      const day = L.todayISO();
      const active = Access.active();
      if (day !== lastDay || active !== lastAccess) { lastDay = day; lastAccess = active; refresh(); }
    }, 30000);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
})();
