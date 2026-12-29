'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractHook, scoreHook, checkScript, renderHookMarkdown } = require('../src/hook');

const GOOD_SCRIPT = [
  'Why did 3 of your logins fail before one worked?',
  'Most people scroll past that pattern without a second look.',
  'Attackers test stolen passwords quietly, one account at a time.',
  'The fix is a unique password plus two-factor login on every account.',
  'What would you check first on your own account?',
].join('\n');

test('extractHook takes the first sentence of the first line', () => {
  assert.equal(extractHook('\n- Why did it fail? More text here.\nNext line.'), 'Why did it fail?');
  assert.equal(extractHook(''), '');
});

test('strong hook scores high with explainable checks', () => {
  const r = scoreHook('Why did 3 of your logins fail before one worked?');
  assert.ok(r.score >= 85, `score ${r.score}`);
  assert.equal(r.grade, 'A');
  assert.equal(r.checks.reduce((s, c) => s + c.max, 0), 100);
});

test('weak opener + clickbait + absolute are penalised', () => {
  const r = scoreHook('Hello guys, in this video you won\'t believe what everyone always does');
  assert.ok(r.score < 55, `score ${r.score}`); // grade D: length/stakes alone cannot save it
  assert.equal(r.checks.find((c) => c.id === 'no-weak-opener').ok, false);
  assert.equal(r.checks.find((c) => c.id === 'no-clickbait').ok, false);
});

test('hook that gives the answer loses payoff-withheld points', () => {
  const r = scoreHook('Your account was locked because the password was wrong?');
  assert.equal(r.checks.find((c) => c.id === 'payoff-withheld').points, 0);
});

test('overlong and empty hooks score low, never crash', () => {
  assert.ok(scoreHook('word '.repeat(30)).score < 55);
  assert.equal(scoreHook('').score, 0);
  assert.equal(scoreHook(null).grade, 'F');
});

test('good script is READY with open-ended closing', () => {
  const r = checkScript(GOOD_SCRIPT);
  assert.equal(r.verdict, 'READY', r.issues.join('; '));
  assert.equal(r.closing, 'open-ended');
  assert.ok(r.estimatedSeconds >= 15 && r.estimatedSeconds <= 60);
});

test('yes/no closing question is flagged', () => {
  const r = checkScript(GOOD_SCRIPT.replace('What would you check first on your own account?', 'Do you use two-factor login?'));
  assert.equal(r.closing, 'yes-no');
  assert.ok(r.issues.some((i) => /yes\/no/.test(i)));
});

test('missing closing question is flagged', () => {
  const r = checkScript(GOOD_SCRIPT.replace('What would you check first on your own account?', 'Stay safe online.'));
  assert.equal(r.closing, 'missing');
  assert.equal(r.verdict, 'NEEDS WORK');
});

test('payoff leaking into the first third is flagged', () => {
  const r = checkScript('Why did your login fail 3 times?\nBecause the password was stolen in a breach.\nAttackers reuse it everywhere they can.\nWhat would you change first?');
  assert.ok(r.issues.some((i) => /Payoff leaks early/.test(i)));
});

test('long sentences and over-target length are flagged', () => {
  const long = 'This one sentence keeps going with far too many words for a caption line to hold comfortably on a phone screen at all today right now.'; // 27 words
  const r = checkScript(`Why did 3 of your logins fail?\n${long}\n${long}\n${long}\nWhat would you check first?`, { targetSeconds: 20 });
  assert.ok(r.longSentences >= 1);
  assert.ok(r.issues.some((i) => /over 25 words/.test(i)));
  assert.ok(r.issues.some((i) => /over the 20s target/.test(i)));
});

test('secrets in a script are redacted from hook output', () => {
  const r = checkScript('Why is api_key=sk-live-1234567890abcdef in your script?\nLine two is here now.\nWhat would you remove first?');
  assert.ok(!JSON.stringify(r).includes('sk-live-1234567890abcdef'));
});

test('markdown render shows score, verdict and honesty note', () => {
  const md = renderHookMarkdown(checkScript(GOOD_SCRIPT));
  assert.match(md, /Hook \+ script check/);
  assert.match(md, /Verdict:\*\* READY/);
  assert.match(md, /does not verify facts/);
});
