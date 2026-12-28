'use strict';
/**
 * Goal Compiler — Part 1 core.
 * Deterministic, zero-dependency, no API key, no network.
 * Turns a messy human goal into a structured brief a human can approve
 * and an AI can execute (chat / coding / content).
 */

const SECRET_PATTERNS = [
  { name: 'openai-style key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'github token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: 'aws access key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'bearer token', re: /\bBearer\s+[A-Za-z0-9._-]{16,}/gi },
  { name: 'assigned secret', re: /\b(api[_-]?key|password|passwd|secret|token)\s*[:=]\s*\S+/gi },
  { name: 'private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
];

function redactSecrets(text) {
  let out = String(text ?? '');
  const found = [];
  for (const { name, re } of SECRET_PATTERNS) {
    out = out.replace(re, (m) => {
      found.push(name);
      // Keep an assignment label readable, hide the value.
      const label = m.match(/^([A-Za-z_-]+\s*[:=]\s*)/);
      return label ? `${label[1]}[REDACTED]` : '[REDACTED]';
    });
  }
  return { text: out, found: [...new Set(found)] };
}

function detectLanguage(text) {
  const s = String(text ?? '');
  const bn = (s.match(/[\u0980-\u09FF]/g) || []).length;
  const zh = (s.match(/[\u4E00-\u9FFF]/g) || []).length;
  const en = (s.match(/[A-Za-z]/g) || []).length;
  const present = [['bn', bn], ['zh', zh], ['en', en]].filter(([, n]) => n > 0);
  if (!present.length) return { code: 'unknown', label: 'unknown', mixed: false };
  present.sort((a, b) => b[1] - a[1]);
  const labels = { bn: 'Bengali', zh: 'Chinese', en: 'English' };
  return { code: present[0][0], label: labels[present[0][0]], mixed: present.length > 1 && present[1][1] >= 4 };
}

const TYPE_SIGNALS = {
  coding: ['code', 'coding', 'app', 'website', 'repo', 'github', 'bug', 'api', 'script', 'software', 'program', 'function', 'cli', 'database', 'login', 'deploy', 'কোড', 'অ্যাপ', 'ওয়েবসাইট', '代码', '软件', '网站', '程序', '开发'],
  content: ['video', 'reel', 'short', 'youtube', 'tiktok', 'douyin', 'bilibili', 'caption', 'script for', 'post', 'blog', 'content', 'thumbnail', 'ভিডিও', 'কনটেন্ট', 'পোস্ট', '视频', '文案', '内容', '字幕', '发布'],
  chat: ['explain', 'help me understand', 'advice', 'plan my', 'study', 'learn', 'write a message', 'reply', 'translate', 'বুঝিয়ে', 'শিখতে', '解释', '学习', '翻译', '帮我'],
};

function detectType(text) {
  const s = ` ${String(text ?? '').toLowerCase()} `;
  const scores = {};
  for (const [type, words] of Object.entries(TYPE_SIGNALS)) {
    scores[type] = words.reduce((n, w) => n + (s.includes(w.toLowerCase()) ? 1 : 0), 0);
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (!ranked[0][1]) return { type: 'chat', scores, confidence: 'low' };
  const confidence = ranked[0][1] >= 3 ? 'high' : ranked[0][1] === 2 ? 'medium' : 'low';
  return { type: ranked[0][0], scores, confidence };
}

const VAGUE = ['something', 'somehow', 'soon', 'best', 'viral', 'good', 'nice', 'etc', 'whatever', 'asap', 'quickly', 'কিছু একটা', 'ভালো', '随便', '尽快', '最好'];

function openQuestions(goal, type, opts) {
  const s = goal.toLowerCase();
  const q = [];
  const vague = VAGUE.filter((w) => s.includes(w));
  if (vague.length) q.push(`Vague words (${vague.join(', ')}): what exactly counts as success?`);
  if (!opts.audience) q.push('Who is this for (audience / user)?');
  if (!opts.deadline) q.push('What is the deadline or time budget?');
  if (type === 'coding') {
    if (!/\b(javascript|typescript|python|node|java|go|rust|php|html|css|react)\b/i.test(goal)) q.push('Which language / stack should be used?');
    if (!/\b(test|tests|tested)\b/i.test(goal)) q.push('What tests prove it works?');
    q.push('Where will it run / be published, and who approves before publishing?');
  }
  if (type === 'content') {
    if (!/\b(youtube|tiktok|douyin|bilibili|facebook|instagram|kuaishou|xiaohongshu|rednote|blog)\b/i.test(goal)) q.push('Which platform(s) will this be published on?');
    if (!/\b(\d+\s*(s|sec|seconds|min|minutes)|short|long)\b/i.test(goal)) q.push('What length / format (e.g. 45s short, 800-word post)?');
    q.push('Which language(s) for voice and captions?');
    q.push('What sources prove the factual claims?');
  }
  if (type === 'chat') {
    q.push('What should the final answer look like (length, format, tone)?');
    q.push('What do you already know / have already tried?');
  }
  return [...new Set(q)];
}

function deliverablesFor(type) {
  return {
    coding: ['Working code in a named folder/repo', 'Tests that pass (command + result shown)', 'README: who it is for, why, how to run', 'Honest limits list', 'Approval before any publish/push'],
    content: ['Hook-first script with payoff withheld', 'Claim/source table (every fact sourced or labelled unproven)', 'Captions in the chosen language(s)', 'Title, description, hashtags per platform', 'AI-disclosure label where required', 'Approval before publishing'],
    chat: ['Direct answer in the requested format', 'Reasons / evidence, not just conclusions', 'Next concrete step', 'Open questions stated plainly'],
  }[type];
}

function acceptanceFor(type) {
  return {
    coding: ['Tests run and pass; output shown, not claimed', 'Example from README actually works when followed', 'No secrets in code, outputs, or commits', 'Nothing published/pushed without human approval'],
    content: ['Every factual claim has a source or is labelled suspected/unproven', 'Numbers/dates copied exactly from sources', 'Hook in first 3 seconds; closing question is open-ended', 'AI visuals labelled conceptual, never presented as real footage', 'Nothing published without human approval'],
    chat: ['Answer addresses the actual goal, not a nearby topic', 'Uncertainty is stated where facts are unverified', 'No invented names, dates, prices, or links'],
  }[type];
}

function safetyFor(type) {
  const base = ['Never include passwords, API keys, ID numbers, or private addresses in prompts or outputs', 'Do not invent facts, sources, or results; say what is unverified', 'Human approves before anything public, sent, or irreversible'];
  if (type === 'coding') base.push('Defensive/educational security only; test only systems you own or are authorised to test', 'No fake/empty commits or fake test results');
  if (type === 'content') base.push('Suspected ≠ proven; keep fact-safety limits from sources', 'Label AI-generated media as AI/conceptual');
  return base;
}

function planFor(type) {
  return {
    coding: ['1. Restate goal + confirm open questions', '2. Design smallest useful version (use cases first)', '3. Build locally', '4. Write and run tests; fix failures', '5. README with who/why/how + limits', '6. Show human; publish only on approval'],
    content: ['1. Pick topic + verify claims against sources', '2. Write hook-first script', '3. Build visuals/audio; label AI media', '4. Captions + title/description/hashtags', '5. QC: facts, sound, captions, disclosure', '6. Show human; publish only on approval'],
    chat: ['1. Restate goal + missing info', '2. Answer directly with evidence', '3. Give next step + open questions'],
  }[type];
}

/**
 * Compile a messy goal into a structured brief.
 * @param {string} rawGoal
 * @param {{type?:string,audience?:string,deadline?:string,constraints?:string|string[]}} [opts]
 */
function compileGoal(rawGoal, opts = {}) {
  const raw = String(rawGoal ?? '').trim();
  if (!raw) throw new Error('goal is empty');
  const { text: goal, found: secretsFound } = redactSecrets(raw);
  const language = detectLanguage(goal);
  const detected = detectType(goal);
  const requested = (opts.type || 'auto').toLowerCase();
  if (!['auto', 'coding', 'content', 'chat'].includes(requested)) throw new Error(`unknown type: ${opts.type} (use coding|content|chat|auto)`);
  const type = requested === 'auto' ? detected.type : requested;
  const constraints = [...(Array.isArray(opts.constraints) ? opts.constraints : opts.constraints ? [opts.constraints] : [])]
    .map((c) => redactSecrets(String(c)).text).filter(Boolean);
  const warnings = [];
  if (secretsFound.length) warnings.push(`Secret-like value(s) detected (${secretsFound.join(', ')}) and redacted from all outputs. Rotate the real secret if it was shared anywhere.`);
  if (requested === 'auto' && detected.confidence === 'low') warnings.push('Type detection confidence is low; pass --type coding|content|chat to be sure.');
  return {
    version: '0.2.0',
    goal,
    language,
    type,
    typeDetection: detected,
    audience: opts.audience ? redactSecrets(String(opts.audience)).text : null,
    deadline: opts.deadline ? redactSecrets(String(opts.deadline)).text : null,
    constraints,
    deliverables: deliverablesFor(type),
    plan: planFor(type),
    acceptanceTests: acceptanceFor(type),
    safetyLimits: safetyFor(type),
    openQuestions: openQuestions(goal, type, opts),
    warnings,
  };
}

const list = (items) => items.map((i) => `- ${i}`).join('\n');
const numbered = (items) => items.join('\n');

function renderMarkdown(b) {
  return `# Goal Brief\n\n**Goal:** ${b.goal}\n\n- **Type:** ${b.type} (detected: ${b.typeDetection.type}, confidence ${b.typeDetection.confidence})\n- **Language:** ${b.language.label}${b.language.mixed ? ' (mixed)' : ''}\n- **Audience:** ${b.audience || '_not given — see open questions_'}\n- **Deadline:** ${b.deadline || '_not given — see open questions_'}\n${b.warnings.length ? `\n> ⚠️ ${b.warnings.join('\n> ⚠️ ')}\n` : ''}\n## Deliverables\n${list(b.deliverables)}\n\n## Plan\n${numbered(b.plan)}\n\n## Constraints\n${b.constraints.length ? list(b.constraints) : '- _none given_'}\n\n## Acceptance tests (done means…)\n${list(b.acceptanceTests)}\n\n## Safety limits\n${list(b.safetyLimits)}\n\n## Open questions (answer before starting)\n${list(b.openQuestions)}\n`;
}

function renderPrompt(b) {
  return `You are helping me with this goal:\n\n"${b.goal}"\n\nType: ${b.type}. Audience: ${b.audience || 'ask me'}. Deadline: ${b.deadline || 'ask me'}.\n${b.constraints.length ? `Constraints: ${b.constraints.join('; ')}.\n` : ''}\nDeliver:\n${list(b.deliverables)}\n\nFollow this plan:\n${numbered(b.plan)}\n\nDone means:\n${list(b.acceptanceTests)}\n\nSafety limits (never break):\n${list(b.safetyLimits)}\n\nBefore starting, ask me these open questions if the answer changes the work:\n${list(b.openQuestions)}\n\nReport honestly: show test/evidence results, state what is unverified, and do not publish/send anything public without my approval.\n`;
}

function renderAgentsMd(b) {
  return `# AGENTS.md — compiled brief\n\n## Goal\n${b.goal}\n\n## Audience\n${b.audience || 'TODO: confirm audience'}\n\n## Deadline\n${b.deadline || 'TODO: confirm deadline'}\n\n## Deliverables\n${list(b.deliverables)}\n\n## Plan\n${numbered(b.plan)}\n\n## Constraints\n${b.constraints.length ? list(b.constraints) : '- None given yet'}\n\n## Acceptance tests\n${list(b.acceptanceTests)}\n\n## Safety limits\n${list(b.safetyLimits)}\n\n## Open questions\n${list(b.openQuestions)}\n\n## Working rules\n- Build and test locally first; show real test output.\n- README must show who it is for, why, and how to use it before announcing anything.\n- No publish/push/post without human approval for that item.\n`;
}

function renderContentBrief(b) {
  return `# Content Script Brief\n\n**Topic / goal:** ${b.goal}\n\n- **Audience:** ${b.audience || '_not given_'}\n- **Deadline:** ${b.deadline || '_not given_'}\n\n## Formula\n- Hook first: question up front, payoff withheld\n- Every claim sourced or labelled suspected/unproven\n- Close with an open-ended opinion question (not yes/no)\n- AI visuals labelled conceptual; disclosure on\n\n## Deliverables\n${list(b.deliverables)}\n\n## Plan\n${numbered(b.plan)}\n\n## Claim / source table (fill before scripting)\n\n| # | Claim (exact wording) | Source | Date | Confidence | Fact-safety limit |\n|---|---|---|---|---|---|\n| 1 |  |  |  | proven / suspected / unproven |  |\n| 2 |  |  |  | proven / suspected / unproven |  |\n| 3 |  |  |  | proven / suspected / unproven |  |\n\n## Acceptance tests\n${list(b.acceptanceTests)}\n\n## Safety limits\n${list(b.safetyLimits)}\n\n## Open questions\n${list(b.openQuestions)}\n`;
}

function renderAll(b) {
  const out = { 'brief.json': JSON.stringify(b, null, 2) + '\n', 'brief.md': renderMarkdown(b), 'prompt.txt': renderPrompt(b) };
  if (b.type === 'coding') out['AGENTS.md'] = renderAgentsMd(b);
  if (b.type === 'content') out['content-brief.md'] = renderContentBrief(b);
  return out;
}

module.exports = { compileGoal, detectLanguage, detectType, redactSecrets, renderMarkdown, renderPrompt, renderAgentsMd, renderContentBrief, renderAll };
