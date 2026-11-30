# Second review (read-only): new features only

Since your last review, Lesson Log gained:
1. `parseReceipt()` in logic.js: reads pasted receipt text (or OCR text) and proposes amount, date and which student paid
   (matching the student's name or "payerNames": names/account numbers).
2. OCR of a screenshot in app.js (`ocrImage`, `prepareImage`) with vendored tesseract.js in vendor/ocr (runs on the phone).
3. Payments can be "to confirm" (`confirmed: false`): not deducted from the balance until confirmed (`ledger()` in logic.js).
4. "Check chat": paste copied WhatsApp messages (iOS "[d/m/yy, h:mm:ss PM] Name: text" and Android "[h:mm am, d/m/yyyy] Name: text").
5. Duplicate payment warning.

Report only real problems, ranked, with file/line and a minimal fix: wrong student matched (false positives, e.g. the
teacher's own name on the receipt), wrong amount picked, date mistakes, data loss, iOS Safari issues with the OCR loading.
Keep it short.
