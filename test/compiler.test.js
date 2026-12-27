'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compileGoal, detectLanguage, detectType, redactSecrets, renderAll, renderPrompt } = require('../src/compiler');
const { parseArgs } = require('../bin/goal-compiler');

test('detects coding type', () => assert.equal(detectType('build a github app with an api and fix the bug').type, 'coding'));
test('detects content type', () => assert.equal(detectType('make a youtube video short with captions').type, 'content'));
test('detects chat type', () => assert.equal(detectType('explain this and help me understand, I want to learn').type, 'chat'));
test('unknown goal defaults chat low confidence', () => { const d = detectType('hello there'); assert.equal(d.type, 'chat'); assert.equal(d.confidence, 'low'); });
test('explicit type overrides detection', () => assert.equal(compileGoal('make a video', { type: 'coding' }).type, 'coding'));
test('invalid type throws', () => assert.throws(() => compileGoal('x', { type: 'magic' }), /unknown type/));
test('empty goal throws', () => assert.throws(() => compileGoal('  '), /empty/));
test('language: english', () => assert.equal(detectLanguage('build an app').code, 'en'));
test('language: bengali', () => assert.equal(detectLanguage('আমি একটি ভিডিও বানাতে চাই').code, 'bn'));
test('language: chinese', () => assert.equal(detectLanguage('我想做一个视频').code, 'zh'));
test('language: mixed flagged', () => assert.equal(detectLanguage('make a video ভিডিও বানাও এখনই').mixed, true));
test('brief has all sections', () => {
  const b = compileGoal('build a login app in javascript with tests', { audience: 'students', deadline: 'Friday' });
  for (const k of ['goal','type','deliverables','constraints','acceptanceTests','safetyLimits','openQuestions','plan']) assert.ok(k in b, k);
  assert.equal(b.audience, 'students'); assert.equal(b.deadline, 'Friday');
});
test('ambiguity: vague + missing audience/deadline questions', () => {
  const b = compileGoal('make something good soon');
  assert.ok(b.openQuestions.some((q) => /Vague/.test(q)));
  assert.ok(b.openQuestions.some((q) => /audience/i.test(q)));
  assert.ok(b.openQuestions.some((q) => /deadline/i.test(q)));
});
test('content questions ask platform and sources', () => {
  const b = compileGoal('make a video about AI hackers');
  assert.ok(b.openQuestions.some((q) => /platform/i.test(q)));
  assert.ok(b.openQuestions.some((q) => /sources/i.test(q)));
});
test('coding acceptance requires shown tests + approval', () => {
  const b = compileGoal('code an api in node');
  assert.ok(b.acceptanceTests.some((t) => /Tests run/.test(t)));
  assert.ok(b.acceptanceTests.some((t) => /approval/.test(t)));
});
test('content acceptance requires sourced claims', () => {
  const b = compileGoal('youtube video short');
  assert.ok(b.acceptanceTests.some((t) => /source/.test(t)));
});
test('secret redacted everywhere + warning', () => {
  const fake = 'sk-' + 'a'.repeat(24);
  const b = compileGoal(`build app using api_key=${fake} please`);
  assert.ok(!JSON.stringify(b).includes(fake));
  assert.ok(b.goal.includes('[REDACTED]'));
  assert.ok(b.warnings.some((w) => /redacted/.test(w)));
  assert.ok(!renderPrompt(b).includes(fake));
});
test('redactSecrets leaves normal text alone', () => {
  const r = redactSecrets('make a video about password safety');
  assert.equal(r.text, 'make a video about password safety'); assert.deepEqual(r.found, []);
});
test('renderAll coding includes AGENTS.md, not content brief', () => {
  const files = renderAll(compileGoal('build a github cli app'));
  assert.ok(files['AGENTS.md'] && files['brief.json'] && files['brief.md'] && files['prompt.txt']);
  assert.ok(!files['content-brief.md']);
});
test('renderAll content includes claim table brief', () => {
  const files = renderAll(compileGoal('make a douyin video with captions'));
  assert.ok(files['content-brief.md'].includes('Claim / source table'));
  assert.ok(!files['AGENTS.md']);
});
test('constraints kept and redacted', () => {
  const b = compileGoal('build app', { constraints: ['no paid APIs', 'token=abc123456789'] });
  assert.equal(b.constraints[0], 'no paid APIs');
  assert.ok(!b.constraints.join(' ').includes('abc123456789'));
});
test('cli parseArgs', () => {
  const o = parseArgs(['make', 'video', '--type', 'content', '--constraint', '45s', '--out', 'out']);
  assert.equal(o.goal, 'make video'); assert.equal(o.type, 'content');
  assert.deepEqual(o.constraints, ['45s']); assert.equal(o.out, 'out');
});
test('cli parseArgs rejects unknown option', () => assert.throws(() => parseArgs(['--nope']), /unknown option/));
