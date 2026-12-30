'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  detectCueLanguage, estimateSeconds, splitIntoLines, buildCaptions,
  renderSrt, renderVtt, renderBilingualText, renderCaptionMarkdown, timestamp,
} = require('../src/captions');

const EN = 'Why did 3 of your logins fail first?\nMost people scroll past that pattern.\nWhat would you check first?';
const ZH = '为什么你的账号被试了三次才成功？\n大多数人看到这个模式都不会多看一眼。\n你会先检查自己账号的什么地方？';

test('language detection covers EN/ZH/BN by script', () => {
  assert.equal(detectCueLanguage('hello world'), 'en');
  assert.equal(detectCueLanguage('你好世界'), 'zh');
  assert.equal(detectCueLanguage('আমি একটি ভিডিও বানাতে চাই'), 'bn');
});

test('timing estimate uses words for EN and characters for ZH, with a floor', () => {
  assert.ok(estimateSeconds('one two three four five') >= 1.9); // 5 words / 2.5
  assert.ok(estimateSeconds('你好世界你好世界') >= 1.9); // 8 chars / 4
  assert.equal(estimateSeconds('hi'), 1.2); // never flashes by
  assert.equal(estimateSeconds(''), 0);
});

test('long sentences split into caption-sized lines, short ones stay whole', () => {
  const lines = splitIntoLines('This is a very long sentence that keeps going with more and more detail added here today.');
  assert.ok(lines.length >= 2);
  assert.ok(lines.every((l) => [...l].length <= 42));
  assert.deepEqual(splitIntoLines('Short line.'), ['Short line.']);
});

test('cues are sequential, timed, and totalled', () => {
  const pack = buildCaptions(EN);
  assert.equal(pack.cues.length, 3);
  assert.equal(pack.cues[0].start, 0);
  assert.ok(pack.cues[1].start > pack.cues[0].end);
  assert.equal(pack.totalSeconds, pack.cues[2].end);
  assert.equal(pack.verdict, 'READY');
});

test('bilingual pack pairs translation line-for-line, Chinese on top', () => {
  const pack = buildCaptions(ZH, { translation: EN });
  assert.equal(pack.bilingual, true);
  assert.equal(pack.cues[0].lang, 'zh');
  assert.match(pack.cues[0].translation, /Why did 3/);
  const srt = renderSrt(pack);
  assert.ok(srt.indexOf('为什么') < srt.indexOf('Why did 3')); // ZH line above EN
});

test('mismatched translation count warns and never invents lines', () => {
  const pack = buildCaptions(EN, { translation: '只有一行。' });
  assert.equal(pack.verdict, 'NEEDS WORK');
  assert.ok(pack.warnings.some((w) => /sentence-for-sentence/.test(w)));
  assert.equal(pack.cues[1].translation, null);
});

test('SRT and VTT timestamps are correctly formatted', () => {
  assert.equal(timestamp(65.5, ','), '00:01:05,500');
  assert.equal(timestamp(3661.25, '.'), '01:01:01.250');
  const pack = buildCaptions(EN);
  assert.match(renderSrt(pack), /^1\n00:00:00,000 --> /);
  assert.match(renderVtt(pack), /^WEBVTT\n\n00:00:00\.000 --> /);
});

test('translation-first order flips the two lines', () => {
  const pack = buildCaptions(ZH, { translation: EN });
  const text = renderBilingualText(pack, { order: 'translation-first' });
  assert.ok(text.indexOf('Why did 3') < text.indexOf('为什么'));
});

test('empty script is NEEDS WORK, never a crash', () => {
  const pack = buildCaptions('   ');
  assert.equal(pack.cues.length, 0);
  assert.equal(pack.verdict, 'NEEDS WORK');
  assert.match(renderCaptionMarkdown(pack), /NEEDS WORK/);
});

test('secrets in a script are redacted from caption output', () => {
  const pack = buildCaptions('My key is sk-1234567890abcdefghij please hide it.');
  assert.ok(!renderSrt(pack).includes('sk-1234567890'));
});

test('markdown report states the estimated-timing honest limit', () => {
  const md = renderCaptionMarkdown(buildCaptions(EN));
  assert.match(md, /estimated from speaking rate/);
  assert.match(md, /does not translate/);
});

test('startAt offsets every cue for an intro/title card', () => {
  const pack = buildCaptions(EN, { startAt: 2 });
  assert.equal(pack.cues[0].start, 2);
});
