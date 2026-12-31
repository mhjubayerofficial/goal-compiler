'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DISCLOSURE_KINDS, buildDisclosure, checkDraft, renderGateMarkdown } = require('../src/gate');

const CLEAN = [
  'Attackers reportedly accessed a test server, and copying is unconfirmed.',
  'The update is scheduled for tomorrow and is not live yet.',
  'Source: fictional vendor note, checked today.',
  'Disclosure: AI-generated visuals are conceptual illustrations, not real footage.',
  'What would you check first?',
].join('\n');

test('disclosure pack covers EN/ZH/BN and rejects unknown kinds', () => {
  assert.match(buildDisclosure(['ai-visuals'], 'en')[0], /not real footage/);
  assert.match(buildDisclosure(['ai-visuals'], 'zh')[0], /并非真实影像/);
  assert.match(buildDisclosure(['ai-voice'], 'bn')[0], /AI-তৈরি কণ্ঠ/);
  assert.throws(() => buildDisclosure(['ai-magic']), /unknown disclosure kind/);
  assert.throws(() => buildDisclosure(['ai-voice'], 'fr'), /lang must be/);
  assert.ok(DISCLOSURE_KINDS.includes('sponsored'));
});

test('clean hedged draft with disclosure is READY', () => {
  const r = checkDraft(CLEAN, { disclosures: ['ai-visuals'] });
  assert.equal(r.verdict, 'READY');
  assert.deepEqual(r.blockers, []);
  assert.equal(r.disclosures.zh.length, 1);
});

test('declared AI visuals without a disclosure line blocks', () => {
  const r = checkDraft('A fictional app had a bad day. Source: fictional note.', { disclosures: ['ai-visuals', 'ai-voice'] });
  assert.equal(r.verdict, 'NOT READY');
  assert.equal(r.blockers.filter((b) => /no disclosure line/.test(b)).length, 2);
});

test('no disclosures declared warns instead of silently passing', () => {
  const r = checkDraft('A fictional app had a bad day.');
  assert.ok(r.warnings.some((w) => /no disclosures declared/.test(w)));
});

test('suspected presented as proven blocks; honest hedge passes', () => {
  const bad = checkDraft('Attackers reportedly stole the database and it is confirmed.', { disclosures: [] });
  assert.ok(bad.blockers.some((b) => /suspected presented as proven/.test(b)));
  const ok = checkDraft('Attackers reportedly accessed a server; theft is not confirmed.', { disclosures: [] });
  assert.ok(!ok.blockers.some((b) => /suspected presented as proven/.test(b)));
});

test('accessed/exposed is not stolen/leaked', () => {
  const bad = checkDraft('The files were exposed and stolen by attackers.', { disclosures: [] });
  assert.ok(bad.blockers.some((b) => /accessed\/exposed ≠ stolen/.test(b)));
  const ok = checkDraft('The files were exposed, not stolen, the vendor said.', { disclosures: [] });
  assert.ok(!ok.blockers.some((b) => /accessed\/exposed/.test(b)));
});

test('scheduled/processing is not live', () => {
  const bad = checkDraft('The video is scheduled and already published live.', { disclosures: [] });
  assert.ok(bad.blockers.some((b) => /scheduled\/processing ≠ live/.test(b)));
  const ok = checkDraft('The video is scheduled for 8am and not live yet.', { disclosures: [] });
  assert.ok(!ok.blockers.some((b) => /scheduled\/processing/.test(b)));
});

test('downloads are not victims', () => {
  const bad = checkDraft('The package had many downloads, so victims were hacked.', { disclosures: [] });
  assert.ok(bad.blockers.some((b) => /downloads ≠ victims/.test(b)));
});

test('"no evidence" is not proof of safety', () => {
  const bad = checkDraft('There is no evidence of a breach, which proves the system is safe.', { disclosures: [] });
  assert.ok(bad.blockers.some((b) => /no evidence/.test(b)));
});

test('statistic claims without a source marker block', () => {
  const r = checkDraft('The fictional app exposed 2 million records in 2026.', { disclosures: [] });
  assert.ok(r.blockers.some((b) => /no source marker/.test(b)));
  const ok = checkDraft('The fictional app exposed 2 million records in 2026. Source: fictional vendor note.', { disclosures: [] });
  assert.ok(!ok.blockers.some((b) => /no source marker/.test(b)));
});

test('a secret in the draft blocks and is never echoed back', () => {
  const fake = 'sk-' + 'a'.repeat(24);
  const r = checkDraft(`Draft note with key ${fake} inside it.`, { disclosures: [] });
  assert.ok(r.blockers.some((b) => /possible secret/.test(b)));
  assert.ok(!JSON.stringify(r).includes(fake));
});

test('empty draft blocks; unknown declared kind throws', () => {
  assert.equal(checkDraft('', { disclosures: [] }).verdict, 'NOT READY');
  assert.throws(() => checkDraft('hello world this is a draft', { disclosures: ['nope'] }), /unknown disclosure kind/);
});

test('absolute wording without a source warns', () => {
  const r = checkDraft('This tool is guaranteed to catch everything for everyone.', { disclosures: [] });
  assert.ok(r.warnings.some((w) => /absolute wording/.test(w)));
});

test('markdown render shows verdict, blockers, disclosure pack and honest limit', () => {
  const md = renderGateMarkdown(checkDraft(CLEAN, { disclosures: ['ai-visuals'] }));
  assert.match(md, /Verdict:\*\* READY/);
  assert.match(md, /Disclosure pack/);
  assert.match(md, /suspected ≠ proven/);
  assert.match(md, /does not prove any claim/);
});
