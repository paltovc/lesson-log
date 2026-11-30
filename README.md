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

OCR by [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0), included in `vendor/ocr`.
