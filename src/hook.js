'use strict';
/**
 * Goal Compiler — Part 3: hook scorer + script structure checker.
 * Scores the first line of a short-form script the way retention works:
 * hook first, payoff withheld, open-ended closing question (not yes/no).
 * Deterministic, zero-dependency, no network. It scores structure only —
 * it cannot tell you whether the claim in the hook is true. Run Part 2
 * (claims ledger) for that; a strong hook on an unproven claim is a risk,
 * not a win, so absolutes/clickbait in the hook are penalised here too.
 */
const { redactSecrets } = require('./compiler');

const WEAK_OPENER = /^(hi|hello|hey|welcome|in this video|today (we|i)|so,? today|let'?s talk about|this video is about)\b/i;
const CLICKBAIT = /\b(you won'?t believe|shocking|mind[- ]?blowing|100%|guaranteed|everyone is|nobody talks about|secret (they|nobody)|changed everything)\b/i;
const ABSOLUTE = /\b(always|never|every|all|none|no one|everyone|impossible|proven|only)\b/i;
const ANSWER_GIVEN = /\b(because|the answer is|that'?s why|so the reason|it turns out)\b/i;
const TENSION = /\b(but|yet|until|still|even|without|before|after|why|how|what if|nobody|no one)\b/i;
const STAKES = /\b(you|your|we|our)\b/i;
const YES_NO_START = /^(do|did|does|is|are|was|were|can|could|will|would|should|have|has)\b/i;
const OPEN_START = /^(what|how|why|which|where|when|who)\b/i;

function words(text) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean);
}

/** First non-empty line, trimmed to its first sentence: that is the hook. */
function extractHook(text) {
  const line = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
    .map((l) => l.replace(/^[-*#>0-9.)\s]+/, '').trim()).find((l) => l.length > 0) || '';
  const m = line.match(/^.*?[.!?](?=\s|$)/);
  return (m ? m[0] : line).trim();
}

function splitSentences(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').split(/\n+/)
    .flatMap((line) => line.replace(/^[-*#>0-9.)\s]+/, '').split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/))
    .map((s) => s.trim()).filter((s) => s.length > 0);
}

/**
 * Score one hook line 0–100. Each check returns points earned / max and
 * plain advice, so the score is explainable, never a black box.
 */
function scoreHook(hookText) {
  const { text: hook } = redactSecrets(String(hookText ?? '').trim());
  const n = words(hook).length;
  const checks = [];
  const add = (id, points, max, advice) => checks.push({ id, points, max, ok: points === max, advice });

  if (!hook) {
    return { hook: '', score: 0, grade: 'F', checks: [{ id: 'present', points: 0, max: 100, ok: false, advice: 'No hook line found — the first line must carry the whole video.' }] };
  }
  // Length: a short-form hook is spoken in ~3 seconds ≈ 4–14 words.
  add('length', n >= 4 && n <= 14 ? 20 : n >= 3 && n <= 18 ? 10 : 0, 20,
    n < 4 ? 'Too short to promise anything — name the subject and the tension.'
      : n > 14 ? `${n} words is too long for an opening line — cut to 14 or fewer, move detail later.`
        : 'Opening length fits the first seconds.');
  add('question-or-tension', (/\?/.test(hook) || TENSION.test(hook)) ? 20 : 0, 20,
    'Open with a question or a tension word (but, until, why, how) so there is something to wait for.');
  add('specific', /\d/.test(hook) ? 15 : 0, 15,
    'Add one exact detail (a number, a date, a name) — specific hooks beat vague ones, and Part 2 will make you source it.');
  add('stakes', STAKES.test(hook) ? 10 : 0, 10,
    'Say who it touches ("your password", "we") so a viewer knows it is about them.');
  add('payoff-withheld', ANSWER_GIVEN.test(hook) ? 0 : 15, 15,
    'The hook already gives the answer ("because…") — withhold the payoff until the end.');
  add('no-weak-opener', WEAK_OPENER.test(hook) ? 0 : 10, 10,
    'Weak opener ("in this video…", "hello guys") — start on the claim, not the greeting.');
  add('no-clickbait', (CLICKBAIT.test(hook) || ABSOLUTE.test(hook)) ? 0 : 10, 10,
    'Absolute/clickbait wording ("never", "everyone", "you won\'t believe") — it overclaims; soften it or source it in the claims ledger.');

  const score = checks.reduce((sum, c) => sum + c.points, 0);
  const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : 'F';
  return { hook, words: n, score, grade, checks };
}

/**
 * Check a whole short script: hook → tension → payoff → open question.
 * options.targetSeconds (default 45): spoken length at ~2.5 words/sec.
 */
function checkScript(text, options = {}) {
  const targetSeconds = options.targetSeconds ?? 45;
  const { text: clean } = redactSecrets(String(text ?? ''));
  const sentences = splitSentences(clean);
  const hook = scoreHook(extractHook(clean));
  const totalWords = words(clean).length;
  const estimatedSeconds = Math.round(totalWords / 2.5);
  const issues = [];

  if (sentences.length < 3) issues.push('Script is under 3 sentences — hook, payoff and closing question each need a line.');
  if (hook.score < 55) issues.push(`Hook scores ${hook.score}/100 (${hook.grade}) — fix the hook before anything else; it decides retention.`);

  // Payoff must not leak into the first third of the script.
  const firstThird = sentences.slice(0, Math.max(1, Math.ceil(sentences.length / 3)));
  if (firstThird.some((s) => ANSWER_GIVEN.test(s))) {
    issues.push('Payoff leaks early ("because…/the answer is…") in the first third — move the explanation after the tension.');
  }

  // Closing: open-ended question, never yes/no.
  const last = sentences[sentences.length - 1] || '';
  let closing = 'missing';
  if (/\?\s*$/.test(last) && OPEN_START.test(last)) closing = 'open-ended';
  else if (/\?\s*$/.test(last) && YES_NO_START.test(last)) closing = 'yes-no';
  else if (/\?\s*$/.test(last)) closing = 'question';
  if (closing === 'missing') issues.push('No closing question — end by asking the viewer something they can answer in comments.');
  if (closing === 'yes-no') issues.push('Closing question is yes/no — reword it open-ended ("What would you…?", "How would you…?") to get real comments.');

  const longSentences = sentences.filter((s) => words(s).length > 25);
  if (longSentences.length) issues.push(`${longSentences.length} sentence(s) over 25 words — hard to caption and hard to say in one breath; split them.`);
  if (estimatedSeconds > targetSeconds + 15) issues.push(`Estimated ${estimatedSeconds}s spoken, well over the ${targetSeconds}s target — cut lines, do not speak faster.`);
  if (totalWords > 0 && estimatedSeconds < 15) issues.push(`Estimated only ${estimatedSeconds}s spoken — too thin to hold a payoff; add the evidence line.`);

  return {
    hook, sentences: sentences.length, words: totalWords, estimatedSeconds,
    targetSeconds, closing, longSentences: longSentences.length, issues,
    verdict: issues.length === 0 ? 'READY' : 'NEEDS WORK',
  };
}

function renderHookMarkdown(result) {
  const lines = [
    '# Hook + script check', '',
    `**Hook:** ${result.hook.hook || '(none)'} — **${result.hook.score}/100 (${result.hook.grade})**`, '',
    '| Check | Points | Advice |', '|---|---|---|',
    ...result.hook.checks.map((c) => `| ${c.id} | ${c.points}/${c.max} | ${c.ok ? 'OK' : c.advice} |`),
    '',
    `**Script:** ${result.sentences} sentences, ${result.words} words, ~${result.estimatedSeconds}s spoken (target ${result.targetSeconds}s), closing: ${result.closing}`,
    `**Verdict:** ${result.verdict}`, '',
  ];
  if (result.issues.length) lines.push('## Fix first', '', ...result.issues.map((i) => `- ${i}`), '');
  lines.push('_Structure score only — it does not verify facts. Run `claims` (Part 2) before publishing._', '');
  return lines.join('\n');
}

module.exports = { extractHook, scoreHook, checkScript, renderHookMarkdown, splitSentences };
