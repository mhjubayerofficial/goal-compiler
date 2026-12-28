'use strict';
/**
 * Goal Compiler — Part 2: claims ledger.
 * Extracts factual-looking claims from a draft (script, post, README) and
 * tracks, for each one: exact wording, source, date, confidence.
 * Deterministic, zero-dependency, no network. It never verifies a claim —
 * it makes unverified claims impossible to miss before publishing.
 * Suspected ≠ proven; unproven claims block the publish gate.
 */
const { redactSecrets } = require('./compiler');

const CONFIDENCE = ['proven', 'suspected', 'unproven'];

// Words that raise the stakes of a claim: absolutes need strong sources.
const ABSOLUTE = /\b(always|never|all|every|none|no one|everyone|proven|guaranteed|first|best|worst|only|exactly|impossible|certainly|definitely)\b/i;
// Hedging language: the draft itself is unsure — keep it labelled suspected.
const HEDGE = /\b(suspected|reportedly|allegedly|may|might|could|possibly|probably|believed|rumoured|rumored|unconfirmed|sources say)\b/i;
const NUMBER = /(\d[\d,.]*\s*(%|percent|million|billion|thousand|k\b|users?|people|dollars?|usd|eur|yuan|rmb|seconds?|minutes?|hours?|days?|years?|x\b)?|\$\s?\d|¥\s?\d)/i;
const DATE = /\b(20\d{2}|19\d{2}|january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
const COMPARISON = /\b(more|less|faster|slower|bigger|smaller|higher|lower|than|compared|versus|vs\.?|double|triple|half)\b/i;
const CAUSAL = /\b(because|caused|causes|leads to|resulted|due to|thanks to|therefore|so that)\b/i;
const ASSERTION = /\b(is|are|was|were|has|have|had|will|can|cannot|must|used|exposed|leaked|stole|stolen|hacked|launched|released|announced|found|showed|reported|said|confirmed|denied|arrested|charged|won|lost|grew|fell|rose|caught|blocked|detected|increased|decreased|reached|passed|failed)\b/i;
// Questions, instructions and opinions are not factual claims.
const NOT_CLAIM = /(\?\s*$|^(please|note|remember|try|use|click|see|check|make sure)\b|\b(i think|i believe|in my opinion|maybe we should|let'?s)\b)/i;

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .flatMap((line) => line.replace(/^[-*#>\s]+/, '').split(/(?<=[.!])\s+(?=[A-Z0-9"“])/))
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
}

function classify(sentence) {
  if (NUMBER.test(sentence) && /%|percent|million|billion|\$|¥/.test(sentence)) return 'statistic';
  if (DATE.test(sentence)) return 'date';
  if (COMPARISON.test(sentence)) return 'comparison';
  if (CAUSAL.test(sentence)) return 'causal';
  if (NUMBER.test(sentence)) return 'statistic';
  return 'assertion';
}

function flagsFor(sentence) {
  const flags = [];
  if (ABSOLUTE.test(sentence)) flags.push('absolute wording — needs a strong source or softer wording');
  if (HEDGE.test(sentence)) flags.push('hedged/suspected language — must stay labelled suspected, not proven');
  if (NUMBER.test(sentence)) flags.push('contains a number — copy it exactly from the source');
  if (DATE.test(sentence)) flags.push('contains a date — verify against the source');
  return flags;
}

/** Extract factual-looking claims. Heuristic: flags candidates for a human. */
function extractClaims(text) {
  const { text: clean } = redactSecrets(String(text ?? ''));
  const claims = [];
  for (const sentence of splitSentences(clean)) {
    if (NOT_CLAIM.test(sentence)) continue;
    const factual = NUMBER.test(sentence) || DATE.test(sentence) || COMPARISON.test(sentence)
      || CAUSAL.test(sentence) || ASSERTION.test(sentence) || HEDGE.test(sentence);
    if (!factual) continue;
    claims.push({ claim: sentence, kind: classify(sentence), flags: flagsFor(sentence) });
  }
  return claims;
}

/** Build a ledger: every claim starts unproven with no source. */
function createLedger(text) {
  const entries = extractClaims(text).map((c, i) => ({
    id: `C${i + 1}`,
    claim: c.claim,
    kind: c.kind,
    flags: c.flags,
    source: null,
    date: null,
    confidence: HEDGE.test(c.claim) ? 'suspected' : 'unproven',
  }));
  return { version: '0.2.0', entries };
}

/** Attach a source to one claim. Returns a new ledger; input is untouched. */
function attachSource(ledger, id, { source, date = null, confidence = 'proven' } = {}) {
  if (!source || !String(source).trim()) throw new Error('source is required');
  if (!CONFIDENCE.includes(confidence)) throw new Error(`confidence must be one of: ${CONFIDENCE.join(', ')}`);
  if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD');
  let found = false;
  const entries = ledger.entries.map((e) => {
    if (e.id !== id) return e;
    found = true;
    // A hedged claim can never be upgraded to proven by attaching a source.
    const capped = HEDGE.test(e.claim) && confidence === 'proven' ? 'suspected' : confidence;
    return { ...e, source: redactSecrets(String(source).trim()).text, date, confidence: capped };
  });
  if (!found) throw new Error(`unknown claim id: ${id}`);
  return { ...ledger, entries };
}

/** Publish gate: ready only when nothing is unproven or unsourced. */
function auditLedger(ledger) {
  const blockers = [];
  const warnings = [];
  for (const e of ledger.entries) {
    if (e.confidence === 'unproven') blockers.push(`${e.id}: unproven — find a source or cut/soften the claim`);
    if (!e.source) blockers.push(`${e.id}: no source attached`);
    if (e.source && !e.date) warnings.push(`${e.id}: source has no date — add when it was published/checked`);
    if (e.confidence === 'suspected') warnings.push(`${e.id}: suspected — publish only with that label visible`);
  }
  return {
    total: ledger.entries.length,
    proven: ledger.entries.filter((e) => e.confidence === 'proven').length,
    suspected: ledger.entries.filter((e) => e.confidence === 'suspected').length,
    unproven: ledger.entries.filter((e) => e.confidence === 'unproven').length,
    ready: ledger.entries.length > 0 && blockers.length === 0,
    blockers,
    warnings,
  };
}

const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

function renderLedgerMarkdown(ledger) {
  const audit = auditLedger(ledger);
  const rows = ledger.entries.map((e) =>
    `| ${e.id} | ${cell(e.claim)} | ${e.kind} | ${cell(e.source) || '_missing_'} | ${e.date || ''} | ${e.confidence} | ${cell(e.flags.join('; '))} |`);
  return [
    '# Claims Ledger', '',
    `**Publish gate:** ${audit.ready ? 'READY' : 'NOT READY'} — ${audit.total} claim(s): ${audit.proven} proven, ${audit.suspected} suspected, ${audit.unproven} unproven.`,
    '',
    '| ID | Claim (exact wording) | Kind | Source | Date | Confidence | Flags |',
    '|---|---|---|---|---|---|---|',
    ...(rows.length ? rows : ['| — | _no factual claims found_ | | | | | |']),
    '',
    ...(audit.blockers.length ? ['## Blockers', ...audit.blockers.map((b) => `- ${b}`), ''] : []),
    ...(audit.warnings.length ? ['## Warnings', ...audit.warnings.map((w) => `- ${w}`), ''] : []),
    'Rule: suspected ≠ proven. Every number/date copied exactly from its source.',
    '',
  ].join('\n');
}

function renderLedgerCsv(ledger) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['id,claim,kind,source,date,confidence,flags'];
  for (const e of ledger.entries) lines.push([e.id, e.claim, e.kind, e.source || '', e.date || '', e.confidence, e.flags.join('; ')].map(q).join(','));
  return lines.join('\n') + '\n';
}

module.exports = { extractClaims, createLedger, attachSource, auditLedger, renderLedgerMarkdown, renderLedgerCsv, CONFIDENCE };
