const SENDER_QUERY_CUTOFF_HOUR = 0; // 12 AM (midnight)
const SENDER_QUERY_OUTPUT_SHEET_PREFIX = ''; // empty => tab name is yyyy-MM-dd

function collectNewslettersBySendersDaily() {
  if (!Array.isArray(NEWSLETTER_SENDERS) || NEWSLETTER_SENDERS.length === 0) {
    throw new Error('NEWSLETTER_SENDERS is missing or empty. Add Senders.js with sender addresses.');
  }

  const now = new Date();
  const windowEnd = new Date(now);
  windowEnd.setHours(SENDER_QUERY_CUTOFF_HOUR, 0, 0, 0); // today 00:00 local
  const windowStart = new Date(windowEnd);
  windowStart.setDate(windowStart.getDate() - 1); // yesterday 00:00 local

  const runDate = Utilities.formatDate(windowStart, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const runSheetName = `${SENDER_QUERY_OUTPUT_SHEET_PREFIX}${runDate}`;
  const sheet = getOrCreateSenderSheet_(runSheetName);
  const existingIds = getExistingSenderMessageIds_(sheet);

  const afterDate = Utilities.formatDate(windowStart, Session.getScriptTimeZone(), 'yyyy/MM/dd');
  const beforeDate = Utilities.formatDate(windowEnd, Session.getScriptTimeZone(), 'yyyy/MM/dd');
  const senderChunks = chunkSenders_(NEWSLETTER_SENDERS, 20);

  const rows = [];
  let totalThreads = 0;
  let scannedMessages = 0;
  let inWindowMessages = 0;
  let duplicateMessages = 0;

  senderChunks.forEach(chunk => {
    const fromQuery = chunk.join(' OR ');
    const baseQuery = `from:(${fromQuery}) after:${afterDate} before:${beforeDate}`;

    let start = 0;
    const pageSize = 100;
    while (true) {
      const threads = GmailApp.search(baseQuery, start, pageSize);
      if (!threads.length) break;
      totalThreads += threads.length;

      threads.forEach(thread => {
        thread.getMessages().forEach(msg => {
          scannedMessages += 1;
          const receivedAt = msg.getDate();
          const inWindow = receivedAt > windowStart && receivedAt <= windowEnd;
          if (!inWindow) return;
          inWindowMessages += 1;

          const id = msg.getId();
          if (existingIds.has(id)) {
            duplicateMessages += 1;
            return;
          }

          rows.push([
            id,
            receivedAt,
            msg.getFrom(),
            msg.getSubject(),
            getSenderMessagePreview_(msg)
          ]);
          existingIds.add(id);
        });
      });

      start += pageSize;
    }
  });

  if (rows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }

  Logger.log(`Senders configured: ${NEWSLETTER_SENDERS.length}`);
  Logger.log(`Threads matched: ${totalThreads}, scanned messages: ${scannedMessages}, in-window: ${inWindowMessages}, duplicates: ${duplicateMessages}`);
  Logger.log(`Saved ${rows.length} newsletters. Window: ${windowStart.toISOString()} -> ${windowEnd.toISOString()}`);
}

function chunkSenders_(senders, chunkSize) {
  const chunks = [];
  for (let i = 0; i < senders.length; i += chunkSize) {
    chunks.push(senders.slice(i, i + chunkSize));
  }
  return chunks;
}

function getSenderMessagePreview_(msg) {
  try {
    return (msg.getPlainBody() || '').slice(0, 5000);
  } catch (e) {
    return '';
  }
}

function getOrCreateSenderSheet_(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Bind this script to your target Google Sheet.');
  }
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(['message_id', 'received_at', 'from', 'subject', 'body_preview']);
  }
  return sheet;
}

function getExistingSenderMessageIds_(sheet) {
  const lastRow = sheet.getLastRow();
  const set = new Set();
  if (lastRow < 2) return set;

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  ids.forEach(r => {
    if (r[0]) set.add(String(r[0]));
  });
  return set;
}
