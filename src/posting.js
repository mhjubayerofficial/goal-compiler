'use strict';
/**
 * Goal Compiler — Part 6: posting pack generator per platform.
 * One approved draft in -> copy-ready title/caption/hashtags/checklist per
 * platform out, with the Part 5 disclosure + fact-safety gate run on every
 * caption. Deterministic, zero-dependency, no network, posts nothing.
 * It never translates, never silently truncates facts, and never upgrades
 * scheduled/processing to "live" — it only prepares the pack for a human.
 */
const { redactSecrets } = require('./compiler');
const { buildDisclosure, checkDraft } = require('./gate');

// Pack defaults (conservative), not a promise about a platform's current
// limits — platforms change them; the checklist says to verify on upload.
const PLATFORMS = {
  facebook:    { label: 'Facebook',    lang: 'en', titleMax: 100, captionMax: 2000, hashtagMax: 5 },
  instagram:   { label: 'Instagram',   lang: 'en', titleMax: 100, captionMax: 2200, hashtagMax: 10 },
  linkedin:    { label: 'LinkedIn',    lang: 'en', titleMax: 100, captionMax: 3000, hashtagMax: 5 },
  bilibili:    { label: 'Bilibili',    lang: 'zh', titleMax: 80,  captionMax: 2000, hashtagMax: 5 },
  douyin:      { label: 'Douyin',      lang: 'zh', titleMax: 55,  captionMax: 1000, hashtagMax: 5 },
  xiaohongshu: { label: 'Xiaohongshu', lang: 'zh', titleMax: 20,  captionMax: 1000, hashtagMax: 10 },
  kuaishou:    { label: 'Kuaishou',    lang: 'zh', titleMax: 55,  captionMax: 1000, hashtagMax: 4 },
};
const PLATFORM_NAMES = Object.keys(PLATFORMS);
const ALIASES = { rednote: 'xiaohongshu', xhs: 'xiaohongshu', fb: 'facebook', ig: 'instagram' };

function resolvePlatform(name) {
  const key = ALIASES[String(name).trim().toLowerCase()] || String(name).trim().toLowerCase();
  if (!PLATFORMS[key]) throw new Error(`unknown platform: ${name} (use ${PLATFORM_NAMES.join(', ')})`);
  return key;
}

/** Normalise hashtags: strip #, drop spaces/punctuation, dedupe (case-insensitive). */
function normalizeHashtags(input = []) {
  const raw = Array.isArray(input) ? input : String(input).split(/[,\s]+/);
  const seen = new Set();
  const tags = [];
  for (const item of raw) {
    const tag = String(item).trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

function cleanField(value, secrets) {
  const { text, found } = redactSecrets(String(value ?? '').trim());
  for (const f of found) if (!secrets.includes(f)) secrets.push(f);
  return text;
}

/**
 * Build a posting pack.
 * opts: { title, titleZh, body, bodyZh, hashtags, platforms, disclosures,
 *         link, schedule } — bodyZh/titleZh are the creator's own Chinese
 * text; if missing, Chinese platforms reuse English and are flagged.
 * Returns { verdict, ready, blockers, warnings, schedule, packs: [...] }.
 * Each pack: { platform, label, lang, title, caption, hashtags,
 *              droppedHashtags, counts, blockers, warnings, checklist }.
 */
function buildPostingPack(opts = {}) {
  const {
    title = '', titleZh = '', body = '', bodyZh = '',
    hashtags = [], platforms = PLATFORM_NAMES, disclosures = [],
    link = '', schedule = '',
  } = opts;
  const keys = [...new Set(platforms.map(resolvePlatform))];
  if (!keys.length) throw new Error('at least one platform is required');
  const secrets = [];
  const clean = {
    title: cleanField(title, secrets), titleZh: cleanField(titleZh, secrets),
    body: cleanField(body, secrets), bodyZh: cleanField(bodyZh, secrets),
    link: cleanField(link, secrets), schedule: cleanField(schedule, secrets),
  };
  const tags = normalizeHashtags(hashtags);
  const blockers = [];
  const warnings = [];
  if (secrets.length) blockers.push(`possible secret in posting input (${secrets.join(', ')}) — redacted here; remove it and rotate the credential before posting`);
  if (!clean.title && !clean.titleZh) blockers.push('no title given — every platform pack needs one');
  if (!clean.body && !clean.bodyZh) blockers.push('no caption/body given — nothing to post');
  if (clean.link && !/^https:\/\//i.test(clean.link)) warnings.push(`link is not https (${clean.link}) — check it before posting`);
  if (clean.schedule) warnings.push(`scheduled for "${clean.schedule}" — verify the timezone on each platform, and scheduled is not live until you see it published`);

  const packs = keys.map((key) => {
    const spec = PLATFORMS[key];
    const zh = spec.lang === 'zh';
    const pBlockers = [];
    const pWarnings = [];
    const pTitle = (zh && clean.titleZh) || clean.title || clean.titleZh;
    const pBody = (zh && clean.bodyZh) || clean.body || clean.bodyZh;
    if (zh && !clean.titleZh && clean.title) pWarnings.push('no Chinese title supplied — English title reused; add your own translation (this tool does not translate)');
    if (zh && !clean.bodyZh && clean.body) pWarnings.push('no Chinese caption supplied — English caption reused; add your own translation (this tool does not translate)');
    if (!zh && !clean.body && clean.bodyZh) pWarnings.push('no English caption supplied — Chinese caption reused');

    const keptTags = tags.slice(0, spec.hashtagMax);
    const droppedTags = tags.slice(spec.hashtagMax);
    if (droppedTags.length) pWarnings.push(`${droppedTags.length} hashtag(s) over the pack default of ${spec.hashtagMax} for ${spec.label}, dropped from this pack: ${droppedTags.map((t) => '#' + t).join(' ')}`);

    // Caption = body + link + disclosure lines (platform language) + hashtags.
    // Disclosure is appended by the pack so it cannot be forgotten; the gate
    // then verifies the finished caption, fact-safety included.
    const disclosureLines = buildDisclosure(disclosures, spec.lang)
      .filter((line) => !pBody.includes(line));
    const captionParts = [pBody];
    if (clean.link) captionParts.push(clean.link);
    captionParts.push(...disclosureLines);
    if (keptTags.length) captionParts.push(keptTags.map((t) => '#' + t).join(' '));
    const caption = captionParts.filter(Boolean).join('\n\n');

    const gate = checkDraft(`${pTitle}\n${caption}`, { disclosures });
    for (const b of gate.blockers) {
      if (/possible secret/.test(b)) continue; // already reported once, above
      pBlockers.push(b);
    }
    if (pTitle.length > spec.titleMax) pBlockers.push(`title is ${pTitle.length} characters, over the pack default of ${spec.titleMax} for ${spec.label} — shorten it yourself; facts are never truncated for you`);
    if (caption.length > spec.captionMax) pBlockers.push(`caption is ${caption.length} characters, over the pack default of ${spec.captionMax} for ${spec.label} — shorten it yourself; facts are never truncated for you`);

    const checklist = [
      'Attach the final file, not a preview/watch-only copy',
      'Paste title and caption exactly as in this pack; re-check numbers and names after pasting',
      disclosures.length ? 'Turn on the platform AI/sponsored label too, if it offers one — the caption disclosure stays either way' : 'If AI made any part of this, declare it and rebuild the pack so disclosure is added',
      clean.schedule ? `Set the schedule to "${clean.schedule}" and confirm the timezone the platform shows` : 'Post now, or set a schedule and confirm the timezone the platform shows',
      'After posting/scheduling, open the post and verify it is actually live — scheduled/processing is not live',
      'Record the live link/ID before moving on; do not post the same item twice if a status is unconfirmed',
    ];
    return {
      platform: key, label: spec.label, lang: spec.lang,
      title: pTitle, caption, hashtags: keptTags, droppedHashtags: droppedTags,
      counts: { title: pTitle.length, titleMax: spec.titleMax, caption: caption.length, captionMax: spec.captionMax },
      blockers: pBlockers, warnings: pWarnings, checklist,
    };
  });

  for (const p of packs) for (const b of p.blockers) blockers.push(`${p.label}: ${b}`);
  return {
    verdict: blockers.length ? 'NOT READY' : 'READY',
    ready: blockers.length === 0,
    blockers, warnings, schedule: clean.schedule || null, packs,
  };
}

function renderPostingMarkdown(result) {
  const lines = [
    '# Posting Pack', '',
    `**Verdict:** ${result.verdict} — ${result.packs.length} platform(s), ${result.blockers.length} blocker(s).`,
    ...(result.schedule ? [`**Schedule:** ${result.schedule} (verify timezone per platform; scheduled ≠ live)`] : []),
    '',
  ];
  if (result.warnings.length) lines.push('## Warnings', ...result.warnings.map((w) => `- ${w}`), '');
  for (const p of result.packs) {
    lines.push(
      `## ${p.label} (${p.lang.toUpperCase()})`, '',
      `**Title** (${p.counts.title}/${p.counts.titleMax}): ${p.title}`, '',
      '**Caption (copy exactly):**', '', '```', p.caption, '```', '',
    );
    if (p.blockers.length) lines.push('**Blockers:**', ...p.blockers.map((b) => `- ${b}`), '');
    if (p.warnings.length) lines.push('**Warnings:**', ...p.warnings.map((w) => `- ${w}`), '');
    lines.push('**Checklist:**', ...p.checklist.map((c) => `- [ ] ${c}`), '');
  }
  lines.push(
    'Honest limits: length/hashtag caps are conservative pack defaults, not a promise about current platform limits — verify on upload. This pack posts nothing, translates nothing, and a READY verdict does not prove any claim (Part 2 tracks sources, Part 5 gates wording).',
    '',
  );
  return lines.join('\n');
}

module.exports = { PLATFORMS, PLATFORM_NAMES, resolvePlatform, normalizeHashtags, buildPostingPack, renderPostingMarkdown };
