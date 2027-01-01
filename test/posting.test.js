'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeHashtags, resolvePlatform, buildPostingPack, renderPostingMarkdown } = require('../src/posting');

const base = {
  title: 'Suspected is not proven',
  titleZh: '怀疑不等于证实',
  body: 'Attackers reportedly accessed a fictional test server, and copying is unconfirmed. Source: fictional vendor note. What would you check first?',
  bodyZh: '据报道，攻击者访问了一台虚构测试服务器，是否复制尚未证实。来源：虚构厂商说明。你会先检查什么？',
  hashtags: ['cybersecurity', '#SOC', '网络安全'],
  disclosures: ['ai-visuals'],
};

test('hashtags are normalised and deduped case-insensitively', () => {
  assert.deepEqual(normalizeHashtags(['#CyberSecurity', 'cybersecurity', 'soc ops', '网络安全!']), ['CyberSecurity', 'socops', '网络安全']);
  assert.deepEqual(normalizeHashtags('a, b #c'), ['a', 'b', 'c']);
});

test('platform aliases resolve, unknown platform throws', () => {
  assert.equal(resolvePlatform('RedNote'), 'xiaohongshu');
  assert.equal(resolvePlatform('ig'), 'instagram');
  assert.throws(() => resolvePlatform('myspace'), /unknown platform/);
});

test('full six-platform pack is READY with per-language disclosure', () => {
  const r = buildPostingPack({ ...base, platforms: ['facebook', 'instagram', 'bilibili', 'douyin', 'xiaohongshu', 'kuaishou'] });
  assert.equal(r.ready, true, r.blockers.join('; '));
  assert.equal(r.packs.length, 6);
  const fb = r.packs.find((p) => p.platform === 'facebook');
  const dy = r.packs.find((p) => p.platform === 'douyin');
  assert.match(fb.caption, /AI-generated visuals are conceptual/);
  assert.match(dy.caption, /AI 生成画面为概念示意/);
  assert.equal(dy.title, '怀疑不等于证实');
});

test('kuaishou pack caps hashtags at 4 and reports the dropped ones', () => {
  const r = buildPostingPack({ ...base, hashtags: ['a', 'b', 'c', 'd', 'e', 'f'], platforms: ['kuaishou'] });
  assert.equal(r.packs[0].hashtags.length, 4);
  assert.deepEqual(r.packs[0].droppedHashtags, ['e', 'f']);
  assert.match(r.packs[0].warnings.join(' '), /dropped/);
});

test('missing Chinese text is flagged, never silently translated', () => {
  const r = buildPostingPack({ title: base.title, body: base.body, platforms: ['douyin'] });
  assert.match(r.packs[0].warnings.join(' '), /does not translate/);
  assert.equal(r.packs[0].title, base.title);
});

test('fact-safety blockers from the gate carry into the pack', () => {
  const r = buildPostingPack({ ...base, body: 'The data was exposed and stolen by hackers.', platforms: ['facebook'] });
  assert.equal(r.ready, false);
  assert.match(r.blockers.join(' '), /accessed\/exposed ≠ stolen/);
});

test('overlong title blocks instead of truncating facts', () => {
  const r = buildPostingPack({ ...base, titleZh: '这是一个明显超过二十个字符限制的中文标题用来测试拦截逻辑是否正常工作', platforms: ['xiaohongshu'] });
  assert.equal(r.ready, false);
  assert.match(r.blockers.join(' '), /never truncated/);
  assert.ok(r.packs[0].title.length > 20); // full title kept for the human to shorten
});

test('empty title/body block the pack', () => {
  const r = buildPostingPack({ platforms: ['facebook'] });
  assert.equal(r.ready, false);
  assert.match(r.blockers.join(' '), /no title/);
  assert.match(r.blockers.join(' '), /no caption/);
});

test('secrets are redacted everywhere and block the pack', () => {
  const r = buildPostingPack({ ...base, body: base.body + ' api_key=sk-1234567890abcdefghij', platforms: ['facebook'] });
  assert.equal(r.ready, false);
  assert.doesNotMatch(JSON.stringify(r), /sk-1234567890abcdefghij/);
  assert.match(r.blockers.join(' '), /possible secret/);
});

test('schedule is echoed with a timezone / not-live warning', () => {
  const r = buildPostingPack({ ...base, platforms: ['facebook'], schedule: '2027-01-02 08:00 Asia/Shanghai' });
  assert.equal(r.schedule, '2027-01-02 08:00 Asia/Shanghai');
  assert.match(r.warnings.join(' '), /scheduled is not live/);
  assert.match(r.packs[0].checklist.join(' '), /verify it is actually live/);
});

test('non-https link warns; https link lands in the caption', () => {
  const bad = buildPostingPack({ ...base, platforms: ['facebook'], link: 'http://example.com/post' });
  assert.match(bad.warnings.join(' '), /not https/);
  const good = buildPostingPack({ ...base, platforms: ['facebook'], link: 'https://example.com/post' });
  assert.match(good.packs[0].caption, /https:\/\/example\.com\/post/);
});

test('disclosure already in the body is not duplicated', () => {
  const body = base.body + ' Disclosure: AI-generated visuals are conceptual illustrations, not real footage.';
  const r = buildPostingPack({ ...base, body, platforms: ['facebook'] });
  assert.equal(r.packs[0].caption.match(/conceptual illustrations/g).length, 1);
});

test('markdown render shows verdict, copy blocks, checklist and honest limits', () => {
  const md = renderPostingMarkdown(buildPostingPack({ ...base, platforms: ['facebook', 'kuaishou'] }));
  assert.match(md, /# Posting Pack/);
  assert.match(md, /Verdict:\*\* READY/);
  assert.match(md, /- \[ \] Attach the final file, not a preview/);
  assert.match(md, /posts nothing, translates nothing/);
});

test('duplicate platforms are deduped', () => {
  const r = buildPostingPack({ ...base, platforms: ['facebook', 'fb', 'facebook'] });
  assert.equal(r.packs.length, 1);
});
