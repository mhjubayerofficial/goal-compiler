'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClaims, createLedger, attachSource, auditLedger, renderLedgerMarkdown, renderLedgerCsv } = require('../src/claims');

const DRAFT = [
  'The breach exposed 300 million records in 2026.',
  'Attackers reportedly used AI to write the malware.',
  'This is the best scanner ever made.',
  'What would you do if your password leaked?',
  'I think this topic will do well.',
  'Please check the description for links.',
].join(' ');

test('extracts factual claims, skips questions/opinions/instructions', () => {
  const claims = extractClaims(DRAFT);
  assert.equal(claims.length, 3);
  assert.match(claims[0].claim, /300 million/);
});

test('classifies statistic and flags numbers and dates', () => {
  const [first] = extractClaims(DRAFT);
  assert.equal(first.kind, 'statistic');
  assert.ok(first.flags.some((f) => f.includes('number')));
  assert.ok(first.flags.some((f) => f.includes('date')));
});

test('absolute wording is flagged', () => {
  const claims = extractClaims(DRAFT);
  assert.ok(claims[2].flags.some((f) => f.includes('absolute')));
});

test('hedged claims start suspected, others unproven', () => {
  const ledger = createLedger(DRAFT);
  assert.equal(ledger.entries[0].confidence, 'unproven');
  assert.equal(ledger.entries[1].confidence, 'suspected');
  assert.equal(ledger.entries[0].id, 'C1');
  assert.equal(ledger.entries[0].source, null);
});

test('fresh ledger is not ready and lists blockers', () => {
  const audit = auditLedger(createLedger(DRAFT));
  assert.equal(audit.ready, false);
  assert.equal(audit.total, 3);
  assert.ok(audit.blockers.some((b) => b.startsWith('C1')));
});

test('attachSource records source/date/confidence without mutating input', () => {
  const ledger = createLedger(DRAFT);
  const next = attachSource(ledger, 'C1', { source: 'Example News report', date: '2026-12-20', confidence: 'proven' });
  assert.equal(next.entries[0].source, 'Example News report');
  assert.equal(next.entries[0].confidence, 'proven');
  assert.equal(ledger.entries[0].source, null);
});

test('hedged claim can never be upgraded to proven', () => {
  const next = attachSource(createLedger(DRAFT), 'C2', { source: 'Industry sources via Example Wire', date: '2026-12-21', confidence: 'proven' });
  assert.equal(next.entries[1].confidence, 'suspected');
});

test('attachSource validates id, source, date, confidence', () => {
  const ledger = createLedger(DRAFT);
  assert.throws(() => attachSource(ledger, 'C99', { source: 'x' }), /unknown claim id/);
  assert.throws(() => attachSource(ledger, 'C1', { source: ' ' }), /source is required/);
  assert.throws(() => attachSource(ledger, 'C1', { source: 'x', date: '20 Dec 2026' }), /YYYY-MM-DD/);
  assert.throws(() => attachSource(ledger, 'C1', { source: 'x', confidence: 'certain' }), /confidence must be/);
});

test('gate opens only when every claim is sourced and none unproven', () => {
  let ledger = createLedger(DRAFT);
  ledger = attachSource(ledger, 'C1', { source: 'Example News', date: '2026-12-20' });
  ledger = attachSource(ledger, 'C2', { source: 'Example Wire', date: '2026-12-21', confidence: 'suspected' });
  assert.equal(auditLedger(ledger).ready, false); // C3 still unproven
  ledger = attachSource(ledger, 'C3', { source: 'Independent benchmark', date: '2026-12-22', confidence: 'suspected' });
  const audit = auditLedger(ledger);
  assert.equal(audit.ready, true);
  assert.ok(audit.warnings.some((w) => w.includes('suspected')));
});

test('empty draft yields empty ledger that is not ready', () => {
  const audit = auditLedger(createLedger('What do you think?'));
  assert.equal(audit.total, 0);
  assert.equal(audit.ready, false);
});

test('secrets in a draft are redacted from claims', () => {
  const ledger = createLedger('The leaked config contained api_key=supersecretvalue123 in 2026.');
  assert.ok(!JSON.stringify(ledger).includes('supersecretvalue123'));
});

test('markdown render shows gate, table and blockers', () => {
  const md = renderLedgerMarkdown(createLedger(DRAFT));
  assert.match(md, /NOT READY/);
  assert.match(md, /\| C1 \|/);
  assert.match(md, /## Blockers/);
  assert.match(md, /suspected ≠ proven/);
});

test('csv render quotes fields and has a header', () => {
  const csv = renderLedgerCsv(createLedger(DRAFT));
  assert.ok(csv.startsWith('id,claim,kind,source,date,confidence,flags\n'));
  assert.match(csv, /"C1"/);
});
