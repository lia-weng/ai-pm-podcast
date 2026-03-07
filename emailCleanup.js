const CLEANUP_REPLY_CUTOFF_PATTERNS = [
  /^On .+wrote:$/i,
  /^-{2,}\s*Original Message\s*-{2,}$/i,
  /^-{2,}\s*Forwarded message\s*-{2,}$/i,
  /^Begin forwarded message:/i
];

const CLEANUP_HEADER_LINE_PATTERNS = [
  /^From:\s+/i,
  /^Date:\s+/i,
  /^Sent:\s+/i,
  /^To:\s+/i,
  /^Cc:\s+/i,
  /^Bcc:\s+/i,
  /^Subject:\s+/i,
  /^Reply-To:\s+/i
];

const CLEANUP_TAIL_NOISE_PATTERNS = [
  /\bunsubscribe\b/i,
  /\bmanage preferences?\b/i,
  /\bemail preferences?\b/i,
  /\bprivacy policy\b/i,
  /\bterms(?: of service)?\b/i,
  /\bview in browser\b/i,
  /\bupdate (?:your )?preferences\b/i,
  /\byou(?:'| a)re receiving this email because\b/i,
  /\bmailing address\b/i,
  /\ball rights reserved\b/i,
  /\bcopyright\b/i,
  /\baddress book\b/i
];

const CLEANUP_PROMO_PATTERNS = [
  /\bsponsor\b/i,
  /\bsponsored\b/i,
  /\badvertisement\b/i,
  /\bpartner message\b/i,
  /\bpresented by\b/i,
  /\bbrought to you by\b/i,
  /\bpromo code\b/i,
  /\blimited time\b/i,
  /\bbuy now\b/i
];

const CLEANUP_TRACKING_PATTERNS = [
  /utm_/i,
  /\btrk\b/i,
  /\btracking\b/i,
  /\bclick here\b/i
];

const CLEANUP_EMOJI_REGEX = /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[\u{1F300}-\u{1FAFF}]|[\u{2600}-\u{27BF}]|[\u{1F3FB}-\u{1F3FF}]|\u{FE0F}|\u{200D}|\u{20E3})/gu;

function cleanEmailText(rawContent) {
  const normalizedInput = normalizeCleanupInput_(rawContent);
  if (!normalizedInput) return '';

  let cleaned = stripEmojis_(normalizedInput);
  cleaned = normalizeWhitespacePass_(cleaned);
  cleaned = stripReplyAndForwardedContent_(cleaned);
  cleaned = removeNoiseBlocks_(cleaned);
  cleaned = stripTrailingSignatureBlocks_(cleaned);
  cleaned = normalizeWhitespacePass_(cleaned);
  return cleaned.trim();
}

function normalizeCleanupInput_(rawContent) {
  if (rawContent === null || rawContent === undefined) return '';
  if (typeof rawContent !== 'string') {
    return String(rawContent);
  }
  return rawContent;
}

function normalizeLineBreaks_(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function stripEmojis_(text) {
  return text.replace(CLEANUP_EMOJI_REGEX, '');
}

function normalizeWhitespacePass_(text) {
  const lines = normalizeLineBreaks_(text)
    .replace(/\t/g, ' ')
    .replace(/\u00A0/g, ' ')
    .split('\n')
    .map(line => line.replace(/[ \t]+$/g, '').replace(/[ \t]{2,}/g, ' '));

  return lines.join('\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

function stripReplyAndForwardedContent_(text) {
  const lines = text.split('\n');
  const kept = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = (lines[i] || '').trim();
    if (isReplyCutoffLine_(trimmed)) break;

    if (isForwardedHeaderStart_(lines, i)) {
      i = consumeForwardedHeader_(lines, i);
      continue;
    }

    if (isQuotedClusterStart_(lines, i)) {
      i = consumeQuotedCluster_(lines, i);
      continue;
    }

    kept.push(lines[i]);
    i += 1;
  }

  return kept.join('\n');
}

function isReplyCutoffLine_(line) {
  return CLEANUP_REPLY_CUTOFF_PATTERNS.some(pattern => pattern.test(line));
}

function isForwardedHeaderStart_(lines, index) {
  const line = (lines[index] || '').trim();
  if (/^Forwarded message:/i.test(line)) return true;
  if (!/^From:\s+/i.test(line)) return false;

  let headerHits = 0;
  for (let i = index + 1; i < Math.min(lines.length, index + 7); i += 1) {
    const probe = (lines[i] || '').trim();
    if (CLEANUP_HEADER_LINE_PATTERNS.some(pattern => pattern.test(probe))) {
      headerHits += 1;
    }
  }
  return headerHits >= 1;
}

function consumeForwardedHeader_(lines, index) {
  let i = index;
  const max = Math.min(lines.length, index + 20);

  while (i < max) {
    const trimmed = (lines[i] || '').trim();
    if (!trimmed) {
      i += 1;
      break;
    }
    if (
      i !== index &&
      !CLEANUP_HEADER_LINE_PATTERNS.some(pattern => pattern.test(trimmed)) &&
      !/^>/.test(trimmed)
    ) {
      break;
    }
    i += 1;
  }

  while (i < lines.length) {
    const trimmed = (lines[i] || '').trim();
    if (!trimmed || /^>/.test(trimmed)) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

function isQuotedClusterStart_(lines, index) {
  const line = (lines[index] || '').trim();
  if (!/^>/.test(line)) return false;

  let quoted = 0;
  for (let i = index; i < Math.min(lines.length, index + 4); i += 1) {
    if (/^>/.test((lines[i] || '').trim())) quoted += 1;
  }
  return quoted >= 3;
}

function consumeQuotedCluster_(lines, index) {
  let i = index;
  while (i < lines.length) {
    const trimmed = (lines[i] || '').trim();
    if (!trimmed || /^>/.test(trimmed)) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

function removeNoiseBlocks_(text) {
  const blocks = toParagraphBlocks_(text);
  if (!blocks.length) return '';

  const kept = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const isTail = i >= Math.floor(blocks.length * 0.6);
    if (shouldDropBlock_(block, isTail)) continue;
    kept.push(block);
  }
  return kept.join('\n\n');
}

function toParagraphBlocks_(text) {
  return normalizeLineBreaks_(text)
    .split(/\n{2,}/)
    .map(block => block.trim())
    .filter(Boolean);
}

function shouldDropBlock_(block, isTail) {
  if (shouldDropPromoBlock_(block)) return true;
  if (isTail && shouldDropTailNoiseBlock_(block)) return true;
  if (shouldDropTrackingOnlyBlock_(block)) return true;
  return false;
}

function shouldDropPromoBlock_(block) {
  const promoHit = CLEANUP_PROMO_PATTERNS.some(pattern => pattern.test(block));
  if (!promoHit) return false;

  const hasUrl = countUrls_(block) > 0;
  const isShort = block.length <= 550;
  return isShort || hasUrl;
}

function shouldDropTailNoiseBlock_(block) {
  if (CLEANUP_TAIL_NOISE_PATTERNS.some(pattern => pattern.test(block))) {
    if (looksLikeContentBlock_(block)) return false;
    return true;
  }

  const urlCount = countUrls_(block);
  if (urlCount >= 2 && block.length <= 500 && !looksLikeContentBlock_(block)) {
    return true;
  }
  return false;
}

function shouldDropTrackingOnlyBlock_(block) {
  if (!CLEANUP_TRACKING_PATTERNS.some(pattern => pattern.test(block))) return false;
  if (countUrls_(block) === 0) return false;
  return !looksLikeContentBlock_(block) && block.length <= 350;
}

function looksLikeContentBlock_(block) {
  const words = block.split(/\s+/).filter(Boolean);
  const hasSentencePunctuation = /[.!?]/.test(block);
  return words.length >= 45 || (words.length >= 30 && hasSentencePunctuation);
}

function countUrls_(text) {
  const matches = text.match(/\b(?:https?:\/\/|www\.)\S+/gi);
  return matches ? matches.length : 0;
}

function stripTrailingSignatureBlocks_(text) {
  const blocks = toParagraphBlocks_(text);
  while (blocks.length && isLikelySignatureBlock_(blocks[blocks.length - 1])) {
    blocks.pop();
  }
  return blocks.join('\n\n');
}

function isLikelySignatureBlock_(block) {
  const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
  if (!lines.length) return true;

  const joined = lines.join(' ');
  const first = lines[0].toLowerCase();

  if (/^(best|thanks|thank you|regards|cheers|sincerely|warmly|respectfully)[,!]?$/.test(first)) {
    return lines.length <= 4;
  }
  if (/^(best|thanks|thank you|regards|cheers|sincerely|warmly|respectfully)[,!]?\s+\S+/i.test(lines[0])) {
    return lines.length <= 3;
  }
  if (/^--$/.test(lines[0])) return true;
  if (/^sent from my\b/i.test(joined)) return true;

  const shortNameLike = lines.length <= 2 && joined.length <= 60 && !/[.!?]/.test(joined);
  return shortNameLike;
}
