const NEWSLETTER_LABEL = 'To-Podcast';
const OUTPUT_SHEET = 'Daily_Newsletters';
const CUTOFF_HOUR = 17; // 5 PM

function collectNewslettersDaily() {
  const tz = Session.getScriptTimeZone();
  const now = new Date();

  // Today's 5:00 PM local time
  const cutoff = new Date(now);
  cutoff.setHours(CUTOFF_HOUR, 0, 0, 0);

  // If run before 5 PM, treat "today's run" as yesterday's cutoff window
  if (now < cutoff) cutoff.setDate(cutoff.getDate() - 1);

  const props = PropertiesService.getScriptProperties();
  const lastCutoffIso = props.getProperty('LAST_CUTOFF_ISO');

  // First run defaults to previous 24h window ending at cutoff
  const windowStart = lastCutoffIso
    ? new Date(lastCutoffIso)
    : new Date(cutoff.getTime() - 24 * 60 * 60 * 1000);

  const windowEnd = cutoff;

  if (windowStart >= windowEnd) {
    Logger.log('No window to process.');
    return;
  }

  const label = GmailApp.getUserLabelByName(NEWSLETTER_LABEL);
  if (!label) throw new Error(`Label "${NEWSLETTER_LABEL}" not found.`);

  const sheet = getOrCreateSheet_(OUTPUT_SHEET);
  const existingIds = getExistingMessageIds_(sheet);

  const rows = [];
  let start = 0;
  const pageSize = 100;

  while (true) {
    const threads = label.getThreads(start, pageSize);
    if (!threads.length) break;

    threads.forEach(thread => {
      thread.getMessages().forEach(msg => {
        const d = msg.getDate();
        const inWindow = d > windowStart && d <= windowEnd;
        if (!inWindow) return;

        const id = msg.getId();
        if (existingIds.has(id)) return;

        rows.push([
          id,
          d,
          msg.getFrom(),
          msg.getSubject(),
          msg.getPlainBody().slice(0, 5000) // trim for sheet size safety
        ]);
        existingIds.add(id);
      });
    });

    start += pageSize;
  }

  if (rows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }

  props.setProperty('LAST_CUTOFF_ISO', windowEnd.toISOString());
  Logger.log(`Saved ${rows.length} newsletters. Window: ${windowStart.toISOString()} -> ${windowEnd.toISOString()}`);
}

function getOrCreateSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create('Newsletter Collector');
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(['message_id', 'received_at', 'from', 'subject', 'body_preview']);
  }
  return sheet;
}

function getExistingMessageIds_(sheet) {
  const lastRow = sheet.getLastRow();
  const set = new Set();
  if (lastRow < 2) return set;

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  ids.forEach(r => { if (r[0]) set.add(String(r[0])); });
  return set;
}
