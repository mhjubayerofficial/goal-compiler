'use strict';
/**
 * Goal Compiler — Part 5: disclosure + fact-safety gate.
 * Last check before publishing a script/post: are AI/sponsored disclosures
 * present for everything declared, and does the wording overclaim what is
 * actually known? Deterministic, zero-dependency, no network.
 * Core rules: suspected ≠ proven, accessed/exposed ≠ stolen/leaked,
 * scheduled/processing ≠ live, downloads ≠ victims.
 * It checks wording, not truth — a clean gate does not prove a claim.
 */
const { redactSecrets } = require('./compiler');
const { extractClaims } = require('./claims');

const DISCLOSURE_KINDS = ['ai-visuals', 'ai-voice', 'ai-script', 'ai-translation', 'sponsored'];

const DISCLOSURE_LINES = {
  'ai-visuals': {
    en: 'Disclosure: AI-generated visuals are conceptual illustrations, not real footage.',
    zh: '声明：AI 生成画面为概念示意，并非真实影像。',
    bn: 'ঘোষণা: AI-তৈরি ভিজ্যুয়াল ধারণাগত চিত্র, আসল ফুটেজ নয়।',
  },
  'ai-voice': {
    en: 'Disclosure: this narration uses an AI-generated voice.',
    zh: '声明：本视频旁白为 AI 生成语音。',
    bn: 'ঘোষণা: এই ভয়েসওভারে AI-তৈরি কণ্ঠ ব্যবহার করা হয়েছে।',
  },
  'ai-script': {
    en: 'Disclosure: AI assisted with drafting this script; facts were checked by a human.',
    zh: '声明：本稿件由 AI 辅助撰写，事实经人工核查。',
    bn: 'ঘোষণা: AI এই স্ক্রিপ্টের খসড়ায় সাহায্য করেছে; তথ্য মানুষ যাচাই করেছে।',
  },
  'ai-translation': {
    en: 'Disclosure: AI assisted with translation; wording was checked by a human.',
    zh: '声明：本内容由 AI 辅助翻译，措辞经人工核查。',
    bn: 'ঘোষণা: AI অনুবাদে সাহায্য করেছে; ভাষা মানুষ যাচাই করেছে।',
  },
  sponsored: {
    en: 'Disclosure: this is a paid/sponsored post.',
    zh: '声明：本内容为付费/赞助内容。',
    bn: 'ঘোষণা: এটি একটি পেইড/স্পনসর করা পোস্ট।',
  },
};

// Does the draft itself already disclose each kind? (EN/ZH/BN phrases)
const DISCLOSURE_PRESENT = {
  'ai-visuals': /(ai[- ]generated (visual|image|video)|conceptual (illustration|visual)|not real footage|AI ?生成画面|概念示意|AI-তৈরি ভিজ্যুয়াল)/i,
  'ai-voice': /(ai[- ]generated voice|synthetic voice|ai voice|AI ?生成语音|AI-তৈরি কণ্ঠ)/i,
  'ai-script': /(ai[- ]assisted (script|draft)|ai assisted with (drafting|the script)|AI ?辅助撰写)/i,
  'ai-translation': /(ai[- ]assisted translation|ai assisted with translation|AI ?辅助翻译)/i,
  sponsored: /(sponsored|paid partnership|paid post|付费|赞助|স্পনসর)/i,
};

const HEDGE = /\b(suspected|reportedly|allegedly|unconfirmed|may have|might have|could have|believed to)\b/i;
const DEFINITIVE = /\b(stole|stolen|leaked|hacked|confirmed|proven|definitely|certainly)\b/i;
const NEGATED = /\b(not|no|never|n't|unconfirmed|unknown|no evidence|no signs?|not confirmed)\b/i;
const ABSOLUTE = /\b(always|never|everyone|no one|guaranteed|first ever|best ever|impossible)\b/i;
const SOURCE_MARKER = /(https?:\/\/|\bsource\s*:|\baccording to\b|\[source\b)/i;

/** Disclosure lines for the declared kinds, in en/zh/bn. Unknown kind throws. */
function buildDisclosure(kinds = [], lang = 'en') {
  if (!['en', 'zh', 'bn'].includes(lang)) throw new Error(`lang must be en, zh or bn, got: ${lang}`);
  return kinds.map((k) => {
    if (!DISCLOSURE_KINDS.includes(k)) throw new Error(`unknown disclosure kind: ${k} (use ${DISCLOSURE_KINDS.join(', ')})`);
    return DISCLOSURE_LINES[k][lang];
  });
}

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .flatMap((line) => line.replace(/^[-*#>\s]+/, '').split(/(?<=[.!])\s+(?=[A-Z0-9"“])/))
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Gate a draft. `disclosures` = kinds the creator declares apply
 * (e.g. ['ai-visuals', 'ai-voice']); each must be disclosed in the draft.
 * Returns { verdict, ready, blockers, warnings, disclosures: {en,zh,bn}, claims }.
 */
function checkDraft(text, { disclosures = [] } = {}) {
  for (const k of disclosures) {
    if (!DISCLOSURE_KINDS.includes(k)) throw new Error(`unknown disclosure kind: ${k} (use ${DISCLOSURE_KINDS.join(', ')})`);
  }
  const raw = String(text ?? '');
  const { text: clean, found: secrets } = redactSecrets(raw);
  const blockers = [];
  const warnings = [];

  if (!clean.trim()) blockers.push('draft is empty — nothing to gate');
  if (secrets.length) blockers.push(`possible secret in draft (${secrets.join(', ')}) — remove it and rotate the credential before publishing`);

  for (const kind of disclosures) {
    if (!DISCLOSURE_PRESENT[kind].test(clean)) {
      blockers.push(`declared "${kind}" but no disclosure line in the draft — add one (see disclosure pack below)`);
    }
  }
  if (!disclosures.length) {
    warnings.push('no disclosures declared — if AI made visuals/voice/script/translation, or this is sponsored, declare it so the gate can check');
  }

  for (const s of splitSentences(clean)) {
    const negated = NEGATED.test(s);
    if (HEDGE.test(s) && DEFINITIVE.test(s) && !negated) {
      blockers.push(`suspected presented as proven: "${s}" — keep the hedge visible or cut the definitive claim`);
    }
    if (/\b(accessed|exposed|visible to)\b/i.test(s) && /\b(stolen|leaked|taken|copied)\b/i.test(s) && !negated) {
      blockers.push(`accessed/exposed ≠ stolen/leaked: "${s}" — say only what is known`);
    }
    if (/\b(scheduled|processing|submitted|under review)\b/i.test(s) && /\b(live|published|posted)\b/i.test(s) && !negated) {
      blockers.push(`scheduled/processing ≠ live: "${s}" — verify it actually went live first`);
    }
    if (/\bdownloads?\b/i.test(s) && /\b(victims?|users? (were )?(affected|hacked|compromised))\b/i.test(s) && !negated) {
      blockers.push(`downloads ≠ victims: "${s}" — downloads do not prove anyone was affected`);
    }
    if (/\bno (evidence|signs?)\b/i.test(s) && /\b(proves?|proof|safe|never happened|no breach)\b/i.test(s) && !/\bnot\b/i.test(s)) {
      blockers.push(`"no evidence" ≠ proof of safety: "${s}" — absence of signs is not proof nothing happened`);
    }
    if (ABSOLUTE.test(s) && !SOURCE_MARKER.test(s)) {
      warnings.push(`absolute wording without a source in the sentence: "${s}" — soften it or cite it`);
    }
  }

  // Statistic/date claims need a source marker somewhere in the draft.
  const claims = extractClaims(clean);
  const needsSource = claims.filter((c) => c.kind === 'statistic' || c.kind === 'date');
  if (needsSource.length && !SOURCE_MARKER.test(clean)) {
    blockers.push(`${needsSource.length} statistic/date claim(s) with no source marker in the draft — add "Source: ..." or run the Part 2 claims ledger first`);
  }

  return {
    verdict: blockers.length ? 'NOT READY' : 'READY',
    ready: blockers.length === 0,
    blockers,
    warnings,
    declared: [...disclosures],
    disclosures: {
      en: buildDisclosure(disclosures, 'en'),
      zh: buildDisclosure(disclosures, 'zh'),
      bn: buildDisclosure(disclosures, 'bn'),
    },
    claims: claims.length,
  };
}

function renderGateMarkdown(result) {
  const lines = [
    '# Disclosure + Fact-Safety Gate', '',
    `**Verdict:** ${result.verdict} — ${result.claims} factual claim(s) found, ${result.blockers.length} blocker(s), ${result.warnings.length} warning(s).`,
    '',
  ];
  if (result.blockers.length) lines.push('## Blockers (fix before publishing)', ...result.blockers.map((b) => `- ${b}`), '');
  if (result.warnings.length) lines.push('## Warnings', ...result.warnings.map((w) => `- ${w}`), '');
  if (result.declared.length) {
    lines.push('## Disclosure pack (paste the line your platform/language needs)', '');
    for (const lang of ['en', 'zh', 'bn']) {
      lines.push(`**${lang.toUpperCase()}**`, ...result.disclosures[lang].map((d) => `- ${d}`), '');
    }
  }
  lines.push(
    'Rules: suspected ≠ proven · accessed/exposed ≠ stolen/leaked · scheduled/processing ≠ live · downloads ≠ victims.',
    'Honest limit: this gate checks wording and disclosure, not truth. A READY verdict does not prove any claim — the Part 2 claims ledger tracks sources.',
    '',
  );
  return lines.join('\n');
}

module.exports = { DISCLOSURE_KINDS, buildDisclosure, checkDraft, renderGateMarkdown };
