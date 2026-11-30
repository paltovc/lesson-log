# Code review request (read-only)

You are reviewing "Lesson Log", a small offline Progressive Web App (vanilla JS, no build step, no dependencies)
for a private English teacher who uses an **iPhone**. She logs, per student: lessons (held / student missed /
teacher cancelled / rescheduled, charged or not) and payments received. Payments are allocated FIFO to the
oldest charged lessons. Data lives only on her phone in IndexedDB; she exports JSON backups.
It can import her existing Google Sheets timesheet (CSV) and a WhatsApp chat export (.txt) to suggest lesson days.

Files: index.html, styles.css, db.js (IndexedDB wrapper), logic.js (pure logic), app.js (UI), sw.js, manifest.webmanifest.

Please review and report, ranked by severity, with file and line:
1. Bugs that could lose or corrupt her records (IndexedDB transactions, restore, imports, duplicates).
2. Wrong money math in `ledger()` (FIFO allocation, rounding, partial payments, edits/deletes).
3. iOS Safari / Home Screen web app problems (storage, dialogs, file inputs, navigator.share, service worker updates, safe areas).
4. WhatsApp export parsing gaps (Android vs iOS formats, 12/24h clocks, locales, multi-line messages).
5. UX problems for a non-technical user on a small phone.
Do not rewrite the app. Keep the report concise; propose minimal fixes only.
