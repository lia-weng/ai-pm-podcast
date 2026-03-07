const SENDER_QUERY_CUTOFF_HOUR = 0; // 12 AM (midnight)
const SENDER_QUERY_OUTPUT_SHEET_PREFIX = ''; // empty => tab name is yyyy-MM-dd
const SENDER_QUERY_STATUS_COLLECTED = 'collected';
const SENDER_QUERY_STATUS_CLEANED = 'cleaned';
const SENDER_QUERY_STATUS_FAILED = 'failed';
const SENDER_QUERY_CONTENT_CELL_LIMIT = 50000;
const SENDER_QUERY_RAW_CONTENT_FOLDER = 'ai-pm-podcast-raw-content';
const SENDER_QUERY_CLEAN_CONTENT_FOLDER = 'ai-pm-podcast-clean-content';
const SENDER_QUERY_HEADERS = [
  'message_id',
  'received_at',
  'from',
  'subject',
  'raw_content',
  'clean_content',
  'status',
  'error',
  'updated_at',
  'source_ref'
];

function collectNewslettersBySendersDaily() {
  if (!Array.isArray(NEWSLETTER_SENDERS) || NEWSLETTER_SENDERS.length === 0) {
    throw new Error('NEWSLETTER_SENDERS is missing or empty. Add newsletterSenders.js with sender addresses.');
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
  let failedMessages = 0;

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

          const updatedAt = new Date();
          let rawContent = '';
          let rawStorage = { cellValue: '', sourceRef: '' };

          try {
            rawContent = getSenderMessageRawContent_(msg);
            rawStorage = getCellSafeContent_(id, rawContent, 'raw');
          } catch (e) {
            failedMessages += 1;
            rows.push([
              id,
              receivedAt,
              msg.getFrom(),
              msg.getSubject(),
              '',
              '',
              SENDER_QUERY_STATUS_FAILED,
              String(e),
              updatedAt,
              ''
            ]);
            existingIds.add(id);
            return;
          }

          try {
            const cleanContent = cleanEmailText(rawContent);
            const cleanStorage = getCellSafeContent_(id, cleanContent, 'clean');

            rows.push([
              id,
              receivedAt,
              msg.getFrom(),
              msg.getSubject(),
              rawStorage.cellValue,
              cleanStorage.cellValue,
              SENDER_QUERY_STATUS_CLEANED,
              '',
              updatedAt,
              mergeSourceRefs_(rawStorage.sourceRef, cleanStorage.sourceRef)
            ]);
          } catch (e) {
            failedMessages += 1;
            rows.push([
              id,
              receivedAt,
              msg.getFrom(),
              msg.getSubject(),
              rawStorage.cellValue,
              '',
              SENDER_QUERY_STATUS_FAILED,
              String(e),
              updatedAt,
              mergeSourceRefs_(rawStorage.sourceRef, '')
            ]);
          }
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
  Logger.log(`Threads matched: ${totalThreads}, scanned messages: ${scannedMessages}, in-window: ${inWindowMessages}, duplicates: ${duplicateMessages}, failed: ${failedMessages}`);
  Logger.log(`Saved ${rows.length} newsletters. Window: ${windowStart.toISOString()} -> ${windowEnd.toISOString()}`);
}

function chunkSenders_(senders, chunkSize) {
  const chunks = [];
  for (let i = 0; i < senders.length; i += chunkSize) {
    chunks.push(senders.slice(i, i + chunkSize));
  }
  return chunks;
}

function getSenderMessageRawContent_(msg) {
  try {
    return msg.getPlainBody() || '';
  } catch (e) {
    throw new Error(`Failed to read raw_content for message ${msg.getId()}: ${e}`);
  }
}

function getCellSafeContent_(messageId, content, contentKind) {
  const normalized = content || '';
  if (normalized.length <= SENDER_QUERY_CONTENT_CELL_LIMIT) {
    return { cellValue: normalized, sourceRef: '' };
  }

  const sourceRef = saveOversizedContent_(messageId, normalized, contentKind);
  return {
    cellValue: `[stored_${contentKind}_in_source_ref:${sourceRef}]`,
    sourceRef
  };
}

function mergeSourceRefs_(rawRef, cleanRef) {
  if (!rawRef && !cleanRef) return '';
  if (rawRef && cleanRef) return `raw=${rawRef};clean=${cleanRef}`;
  if (rawRef) return `raw=${rawRef}`;
  return `clean=${cleanRef}`;
}

function getOrCreateSenderSheet_(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Bind this script to your target Google Sheet.');
  }
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  ensureSenderSheetHeaders_(sheet);
  return sheet;
}

function ensureSenderSheetHeaders_(sheet) {
  const maxColumns = sheet.getMaxColumns();
  if (maxColumns < SENDER_QUERY_HEADERS.length) {
    sheet.insertColumnsAfter(maxColumns, SENDER_QUERY_HEADERS.length - maxColumns);
  }
  sheet.getRange(1, 1, 1, SENDER_QUERY_HEADERS.length).setValues([SENDER_QUERY_HEADERS]);
}

function saveOversizedContent_(messageId, content, contentKind) {
  const folder = getOrCreateContentFolder_(contentKind);
  const fileName = `${contentKind}_${messageId}.txt`;
  const existing = folder.getFilesByName(fileName);
  if (existing.hasNext()) {
    return existing.next().getUrl();
  }

  const file = folder.createFile(fileName, content, MimeType.PLAIN_TEXT);
  return file.getUrl();
}

function getOrCreateContentFolder_(contentKind) {
  const folderName = contentKind === 'clean'
    ? SENDER_QUERY_CLEAN_CONTENT_FOLDER
    : SENDER_QUERY_RAW_CONTENT_FOLDER;
  const existing = DriveApp.getFoldersByName(folderName);
  if (existing.hasNext()) {
    return existing.next();
  }
  return DriveApp.createFolder(folderName);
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
