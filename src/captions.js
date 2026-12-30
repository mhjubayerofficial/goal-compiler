'use strict';
/**
 * Goal Compiler — Part 4: caption timing + bilingual caption pack.
 * Turns a finished short-form script into timed caption cues and exports
 * SRT / WebVTT / plain bilingual text (e.g. Chinese on top, English
 * underneath, the format used on Bilibili/Douyin/Xiaohongshu/Kuaishou).
 *
 * Honest limits: timing is ESTIMATED from speaking rate, not measured
 * from audio — nudge it against the real voiceover before publishing.
 * It does NOT translate: you supply the second language line-for-line
 * and it pairs, times and checks them. A mismatched line count is a
 * hard warning, never silently padded or dropped.
 */
const { redactSecrets } = require('./compiler');

const RATES = { en: 2.5, bn: 2.2, zh: 4.0 }; // spoken units/sec: words (EN/BN), characters (ZH)
const MAX_LINE = { en: 42, bn: 42, zh: 20 }; // readable chars on one caption line

function detectCueLanguage(text) {
  const s = String(text ?? '');
  if (/[一-鿿]/.test(s)) return 'zh';
  if (/[ঀ-৿]/.test(s)) return 'bn';
  return 'en';
}

/** Spoken units: CJK counts characters, everything else counts words. */
function spokenUnits(text, lang) {
  const s = String(text ?? '').trim();
  if (!s) return 0;
  if (lang === 'zh') return s.replace(/[\s，。！？、；：,.!?;:"'“”‘’()（）]/g, '').length;
  return s.split(/\s+/).filter(Boolean).length;
}

function estimateSeconds(text, lang = detectCueLanguage(text)) {
  const units = spokenUnits(text, lang);
  if (!units) return 0;
  return Math.max(1.2, units / (RATES[lang] || RATES.en));
}

/** Split a script into caption-sized lines: sentences, then clauses. */
function splitIntoLines(text, options = {}) {
  const clean = redactSecrets(String(text ?? '')).text.replace(/\r\n/g, '\n');
  const sentences = clean.split(/\n+/)
    .flatMap((line) => line.replace(/^[-*#>0-9.)\s]+/, '').split(/(?<=[.!?。！？])\s*/))
    .map((s) => s.trim()).filter(Boolean);
  const lines = [];
  for (const sentence of sentences) {
    const lang = detectCueLanguage(sentence);
    const max = options.maxChars ?? MAX_LINE[lang];
    if ([...sentence].length <= max) { lines.push(sentence); continue; }
    // Long sentence: break at clause punctuation first, then by length.
    const clauses = sentence.split(/(?<=[,;:，；：、])\s*/).map((c) => c.trim()).filter(Boolean);
    let current = '';
    const flush = () => { if (current) { lines.push(current); current = ''; } };
    for (const clause of clauses) {
      const joined = current ? `${current} ${clause}` : clause;
      if ([...joined].length <= max) { current = joined; continue; }
      flush();
      if ([...clause].length <= max) { current = clause; continue; }
      // Still too long: hard-split on word (or character, for ZH) boundaries.
      const parts = lang === 'zh' ? [...clause] : clause.split(/\s+/);
      let chunk = '';
      for (const part of parts) {
        const next = chunk ? (lang === 'zh' ? chunk + part : `${chunk} ${part}`) : part;
        if ([...next].length > max && chunk) { lines.push(chunk); chunk = part; }
        else chunk = next;
      }
      current = chunk;
    }
    flush();
  }
  return lines;
}

/** Raw sentences (no caption splitting) — the pairing unit. */
function splitSentences(text) {
  const clean = redactSecrets(String(text ?? '')).text.replace(/\r\n/g, '\n');
  return clean.split(/\n+/)
    .flatMap((line) => line.replace(/^[-*#>0-9.)\s]+/, '').split(/(?<=[.!?。！？])\s*/))
    .map((x) => x.trim()).filter(Boolean);
}

/** Split one translated sentence into exactly n chunks (words, or
 *  characters for ZH) so it stays inside its own sentence's cues. */
function splitIntoN(text, n) {
  if (n <= 1) return [text];
  const lang = detectCueLanguage(text);
  const parts = lang === 'zh' ? [...text] : text.split(/\s+/).filter(Boolean);
  if (parts.length <= n) return [...parts, ...Array(n - parts.length).fill('')].slice(0, n);
  const chunks = [];
  for (let i = 0; i < n; i++) {
    const from = Math.round((i * parts.length) / n);
    const to = Math.round(((i + 1) * parts.length) / n);
    chunks.push(parts.slice(from, to).join(lang === 'zh' ? '' : ' '));
  }
  return chunks;
}

/**
 * Build timed cues. options: { translation (string), startAt, gap,
 * maxChars }. Pairing is SENTENCE-for-sentence: write one translated
 * sentence per script sentence. Each primary sentence is split into
 * caption cues and its translation is split inside those cues, so a
 * translation can never drift onto the wrong sentence. A sentence
 * count mismatch is flagged, never padded with invented lines.
 */
function buildCaptions(text, options = {}) {
  const sentences = splitSentences(text);
  let translated = null;
  const warnings = [];
  if (options.translation != null && String(options.translation).trim()) {
    translated = splitSentences(options.translation);
    if (translated.length !== sentences.length) {
      warnings.push(
        `Translation has ${translated.length} sentence(s) but the script has ${sentences.length} — ` +
        'pairing is sentence-for-sentence, so fix the translation; unpaired sentences are flagged, never invented.');
    }
  }
  const rows = [];
  sentences.forEach((sentence, i) => {
    const lines = splitIntoLines(sentence, options);
    const chunks = translated
      ? (translated[i] != null ? splitIntoN(translated[i], lines.length) : lines.map(() => null))
      : lines.map(() => null);
    lines.forEach((line, j) => rows.push({ text: line, translation: chunks[j] || null }));
  });
  let cursor = options.startAt ?? 0;
  const gap = options.gap ?? 0.08;
  const cues = rows.map((row, i) => {
    const lang = detectCueLanguage(row.text);
    const duration = estimateSeconds(row.text, lang);
    const cue = {
      index: i + 1, start: round3(cursor), end: round3(cursor + duration),
      duration: round3(duration), lang, text: row.text,
      translation: row.translation,
      charsPerSecond: round3([...row.text].length / duration),
    };
    cursor += duration + gap;
    return cue;
  });
  for (const cue of cues) {
    const max = options.maxChars ?? MAX_LINE[cue.lang];
    if ([...cue.text].length > max) warnings.push(`Cue ${cue.index}: line over ${max} characters — viewers cannot read it in time.`);
    if (cue.charsPerSecond > 20) warnings.push(`Cue ${cue.index}: ${cue.charsPerSecond} chars/sec is too fast to read (aim \u2264 20).`);
    if (cue.duration > 7) warnings.push(`Cue ${cue.index}: on screen ${cue.duration}s — split it, captions should change every few seconds.`);
    if (translated && cue.translation === null) warnings.push(`Cue ${cue.index}: no translation sentence paired.`);
  }
  if (!cues.length) warnings.push('No caption lines found — the script is empty.');
  return {
    cues, warnings,
    totalSeconds: cues.length ? cues[cues.length - 1].end : 0,
    languages: [...new Set(cues.map((c) => c.lang))],
    bilingual: Boolean(translated),
    verdict: cues.length && warnings.length === 0 ? 'READY' : 'NEEDS WORK',
  };
}

function round3(n) { return Math.round(n * 1000) / 1000; }

function timestamp(seconds, separator) {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000), milli = ms % 1000;
  const pad = (v, n = 2) => String(v).padStart(n, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(milli, 3)}`;
}

/** Lines for one cue in display order. order: 'primary-first' (default)
 *  or 'translation-first'. Chinese voice + English under = primary-first
 *  when the script is Chinese. */
function cueLines(cue, order = 'primary-first') {
  if (!cue.translation) return [cue.text];
  return order === 'translation-first' ? [cue.translation, cue.text] : [cue.text, cue.translation];
}

function renderSrt(pack, options = {}) {
  return pack.cues.map((cue) => [
    String(cue.index),
    `${timestamp(cue.start, ',')} --> ${timestamp(cue.end, ',')}`,
    ...cueLines(cue, options.order), '',
  ].join('\n')).join('\n');
}

function renderVtt(pack, options = {}) {
  const body = pack.cues.map((cue) => [
    `${timestamp(cue.start, '.')} --> ${timestamp(cue.end, '.')}`,
    ...cueLines(cue, options.order), '',
  ].join('\n')).join('\n');
  return `WEBVTT\n\n${body}`;
}

/** Plain two-line-per-cue text for editors that take pasted captions. */
function renderBilingualText(pack, options = {}) {
  return pack.cues.map((cue) => cueLines(cue, options.order).join('\n')).join('\n\n') + '\n';
}

function renderCaptionMarkdown(pack, options = {}) {
  const lines = [
    '# Caption pack', '',
    `**${pack.cues.length} cues, ~${pack.totalSeconds}s total, languages: ${pack.languages.join(', ') || 'none'}${pack.bilingual ? ', bilingual' : ''}**`,
    `**Verdict:** ${pack.verdict}`, '',
    '| # | Start | End | Caption |', '|---|---|---|---|',
    ...pack.cues.map((c) => `| ${c.index} | ${timestamp(c.start, '.')} | ${timestamp(c.end, '.')} | ${cueLines(c, options.order).join(' / ')} |`),
    '',
  ];
  if (pack.warnings.length) lines.push('## Fix first', '', ...pack.warnings.map((w) => `- ${w}`), '');
  lines.push('_Timing is estimated from speaking rate, not measured from audio — check it against the real voiceover. This tool pairs translations; it does not translate._', '');
  return lines.join('\n');
}

module.exports = {
  detectCueLanguage, spokenUnits, estimateSeconds, splitIntoLines,
  buildCaptions, splitSentences, splitIntoN, renderSrt, renderVtt, renderBilingualText, renderCaptionMarkdown, timestamp,
};
