# Lesson Log

A simple, offline app for private teachers to log lessons and payments.

**Open it:** https://paltovc.github.io/lesson-log/

- Tap to mark each lesson: held, student missed, or cancelled.
- Record payments; they cover the oldest lessons first. Payments read from a receipt stay "to confirm" until you check your bank.
- Import an existing timesheet (CSV) or a WhatsApp chat to suggest lesson days.
- Read a transfer screenshot on the phone (OCR) and recognise who paid.
- Send a balance summary by WhatsApp. Backup and restore.

**Privacy:** there are no accounts and no server. All records stay on the phone (IndexedDB). Save a backup now and then.

**Install on iPhone:** open the link in Safari › Share › Add to Home Screen.

## Activating a one-month trial

On the iPhone, install the app and open its Home Screen icon. Go to **More → Device access → Copy code** and send that installation code to the owner.

The owner runs `node tools/activate-month.cjs INSTALLATION-CODE` in the repository, then publishes the generated `access-grants.json` alongside the app. Only a hash of the installation code and the start and expiry timestamps go into that file. Repeating the command while the grant is active keeps the original expiry. Running it after expiry grants a new month.

On the iPhone, tap **Check activation** once while online. The trial runs from the owner's approval time to the same local time one calendar month later in New Zealand. If the next month is shorter, it ends on that month's last day. Recording works offline during the trial. After expiry, records remain readable and can be exported to CSV or backed up as JSON. A new installation needs its own approval.

OCR by [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0), included in `vendor/ocr`.
