const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const student = { id: 'ana', name: 'Ana', currency: 'NZD', rate: 25, days: [1] };
const lesson = { id: 'a', studentId: 'ana', date: '2026-11-23', status: 'held', charged: true, price: 25 };
const payment = { id: 'p', studentId: 'ana', date: '2026-11-30', amount: 40 };

test('FIFO keeps pending payments separate and shows the partial balance', () => {
  const second = { ...lesson, id: 'b', date: '2026-11-30' };
  const pending = { ...payment, id: 'q', amount: 20, confirmed: false };
  const ledger = L.ledger(student, [lesson, second], [payment, pending]);
  assert.equal(ledger.balance, 10);
  assert.equal(ledger.coverage.a.state, 'paid');
  assert.equal(ledger.coverage.b.missing, 10);
  assert.match(L.summaryText(student, ledger), /10\.00 NZD left/);
});

test('paid rows with missing details require a decision, and a report is not a timesheet', () => {
  const r = L.parseTimesheet('Date,Paid,Date paid,Amount\n23/11/2026,Yes,,\n30/11/2026,No,,');
  assert.deepEqual(r.issues, [{ row: 2, date: '2026-11-23' }]);
  assert.deepEqual(r.lessons, [{ date: '2026-11-30' }]);
  assert.throws(() => L.parseTimesheet('Student,Type,Date,Amount\nAna,Payment,2026-11-30,25'));
});

test('shared payer and conflicting currencies stay ambiguous', () => {
  const students = [student, { ...student, id: 'bia', name: 'Bia' }].map(s => ({ ...s, payerNames: 'Maria' }));
  const p = L.parseReceipt('From: Maria\nValor: R$ 100,00\n30/11/2026', students);
  assert.equal(p.currency, 'BRL');
  assert.equal(p.amount, 100);
  assert.equal(p.studentId, null);
  assert.deepEqual(p.candidates, ['ana', 'bia']);
  assert.equal(L.parseReceipt('R$ 100\nNZD 100').amount, null);
});

test('chat keeps link senders, multiline messages and next-day evidence', () => {
  const r = L.parseWhatsApp('[30/11/26, 6:01 pm] Ana: Tomorrow?\nhttps://meet.google.com/test\n01/12/2026, 17:08 - Kat: https://meet.google.com/test');
  assert.deepEqual(r.days.map(d => [d.linkSenders, d.doubt]), [[['Ana'], true], [['Kat'], false]]);
});

test('restore rejects broken relationships, duplicates and impossible dates before writing', () => {
  const data = { students: [student], lessons: [lesson], payments: [payment] };
  const file = { app: 'lesson-log', version: 1, data };
  assert.equal(L.validateBackup(file), '');
  assert.match(L.validateBackup({ ...file, version: 99 }), /version/);
  assert.match(L.validateBackup({ ...file, data: { ...data, lessons: [lesson, lesson] } }), /repeated/);
  assert.match(L.validateBackup({ ...file, data: { ...data, payments: [{ ...payment, studentId: 'other' }] } }), /matching student/);
  assert.match(L.validateBackup({ ...file, data: { ...data, lessons: [{ ...lesson, date: '2026-02-30' }] } }), /invalid date/);
});

test('timesheet rows that only say "Yes" and the date paid are lessons covered by that transfer', () => {
  const csv = 'Date,Paid,Date paid,Amount\n11/06/26,Yes,13/06/26,150\n15/06/26,Yes,13/06/26,\n18/06/26,Yes,13/06/26,\n31/08/26,,,';
  const r = L.parseTimesheet(csv);
  assert.equal(r.lessons.length, 4);
  assert.deepEqual(r.payments, [{ date: '2026-06-13', amount: 150 }]);
  assert.deepEqual(r.issues, []);
});
