#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { compileGoal, renderMarkdown, renderPrompt, renderAgentsMd, renderContentBrief, renderAll } = require('../src/compiler');
const { createLedger, auditLedger, renderLedgerMarkdown, renderLedgerCsv } = require('../src/claims');
const { checkScript, renderHookMarkdown } = require('../src/hook');
const { buildCaptions, renderSrt, renderVtt, renderBilingualText, renderCaptionMarkdown } = require('../src/captions');
const { checkDraft, renderGateMarkdown } = require('../src/gate');
const { buildPostingPack, renderPostingMarkdown } = require('../src/posting');

const HELP = `goal-compiler — compile a messy human goal into a brief humans approve and AI can execute.

Usage:
  goal-compiler "make a video about X" [--type coding|content|chat|auto]
  goal-compiler --file goal.txt [--audience "..."] [--deadline "..."]
  echo "build an app" | goal-compiler --stdin
  goal-compiler claims --file draft.txt [--format markdown|json|csv] [--out <dir>]
      Part 2: extract factual claims into a ledger with a publish gate
      (every claim needs a source; suspected is never upgraded to proven).
  goal-compiler hook --file script.txt [--format markdown|json] [--out <dir>]
      Part 3: score the hook and check script structure (payoff withheld,
      open-ended closing question, spoken length).
  goal-compiler captions --file script-zh.txt [--translation script-en.txt]
      [--format markdown|srt|vtt|text|json] [--out <dir>]
      Part 4: timed bilingual caption pack (primary line on top, e.g.
      Chinese voice with English underneath). Timing is estimated from
      speaking rate; it pairs your translation, it does not translate.
  goal-compiler gate --file draft.txt [--ai-visuals] [--ai-voice]
      [--ai-script] [--ai-translation] [--sponsored]
      [--format markdown|json] [--out <dir>]
      Part 5: disclosure + fact-safety gate before publishing. Declared
      AI/sponsored use must be disclosed in the draft; suspected is not
      proven, accessed/exposed is not stolen, scheduled is not live.
  goal-compiler post --title "..." --file caption-en.txt
      [--title-zh "..."] [--file-zh caption-zh.txt]
      [--platforms facebook,instagram,bilibili,douyin,xiaohongshu,kuaishou]
      [--hashtags "cybersecurity,soc"] [--link https://...]
      [--schedule "2027-01-02 08:00 Asia/Shanghai"] [--ai-visuals] ...
      [--format markdown|json] [--out <dir>]
      Part 6: copy-ready posting pack per platform (title, caption with
      disclosure appended, capped hashtags, checklist), gate-checked.
      Posts nothing; exit 1 when NOT READY.

Options:
  --type <t>          coding | content | chat | auto (default auto)
  --audience <text>   who it is for
  --deadline <text>   deadline / time budget
  --constraint <text> repeatable
  --format <f>        markdown | json | prompt | agents | content | all (default markdown)
  --out <dir>         write all outputs into a folder instead of printing
  --file <path>       read goal from file
  --stdin             read goal from stdin
  --help              this help
`;

function parseArgs(argv) {
  const opts = { constraints: [], format: 'markdown', type: 'auto', disclosures: [], hashtags: [] };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--type') opts.type = next();
    else if (a === '--audience') opts.audience = next();
    else if (a === '--deadline') opts.deadline = next();
    else if (a === '--constraint') opts.constraints.push(next());
    else if (a === '--format') opts.format = next();
    else if (a === '--out') opts.out = next();
    else if (a === '--file') opts.file = next();
    else if (a === '--stdin') opts.stdin = true;
    else if (a === '--translation') opts.translation = next();
    else if (a === '--ai-visuals') opts.disclosures.push('ai-visuals');
    else if (a === '--ai-voice') opts.disclosures.push('ai-voice');
    else if (a === '--ai-script') opts.disclosures.push('ai-script');
    else if (a === '--ai-translation') opts.disclosures.push('ai-translation');
    else if (a === '--sponsored') opts.disclosures.push('sponsored');
    else if (a === '--title') opts.title = next();
    else if (a === '--title-zh') opts.titleZh = next();
    else if (a === '--file-zh') opts.fileZh = next();
    else if (a === '--platforms') opts.platforms = next().split(',').map((x) => x.trim()).filter(Boolean);
    else if (a === '--hashtags') opts.hashtags.push(...next().split(',').map((x) => x.trim()).filter(Boolean));
    else if (a === '--link') opts.link = next();
    else if (a === '--schedule') opts.schedule = next();
    else if (a.startsWith('--')) throw new Error(`unknown option: ${a}`);
    else positional.push(a);
  }
  opts.goal = positional.join(' ');
  return opts;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) { process.stdout.write(HELP); return 0; }
  const sub = opts.goal.split(' ')[0];
  const inline = opts.goal.slice(sub.length).trim();
  let goal = opts.goal;
  if (opts.file) goal = fs.readFileSync(opts.file, 'utf8');
  else if (opts.stdin || !goal || ((sub === 'claims' || sub === 'hook' || sub === 'captions' || sub === 'gate') && !inline)) goal = fs.readFileSync(0, 'utf8');
  else if (sub === 'claims' || sub === 'hook' || sub === 'captions' || sub === 'gate') goal = inline;
  if (sub === 'claims') {
    const ledger = createLedger(goal);
    if (opts.out) {
      fs.mkdirSync(opts.out, { recursive: true });
      const files = {
        'claims.md': renderLedgerMarkdown(ledger),
        'claims.json': JSON.stringify({ ...ledger, audit: auditLedger(ledger) }, null, 2) + '\n',
        'claims.csv': renderLedgerCsv(ledger),
      };
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(opts.out, name), content);
        process.stdout.write(`wrote ${path.join(opts.out, name)}\n`);
      }
      return 0;
    }
    const formats = {
      markdown: () => renderLedgerMarkdown(ledger),
      json: () => JSON.stringify({ ...ledger, audit: auditLedger(ledger) }, null, 2) + '\n',
      csv: () => renderLedgerCsv(ledger),
    };
    if (!formats[opts.format]) throw new Error(`unknown claims format: ${opts.format} (use markdown|json|csv)`);
    process.stdout.write(formats[opts.format]());
    return 0;
  }
  if (sub === 'hook') {
    const result = checkScript(goal);
    if (opts.out) {
      fs.mkdirSync(opts.out, { recursive: true });
      const files = {
        'hook.md': renderHookMarkdown(result),
        'hook.json': JSON.stringify(result, null, 2) + '\n',
      };
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(opts.out, name), content);
        process.stdout.write(`wrote ${path.join(opts.out, name)}\n`);
      }
      return 0;
    }
    const formats = {
      markdown: () => renderHookMarkdown(result),
      json: () => JSON.stringify(result, null, 2) + '\n',
    };
    if (!formats[opts.format]) throw new Error(`unknown hook format: ${opts.format} (use markdown|json)`);
    process.stdout.write(formats[opts.format]());
    return 0;
  }
  if (sub === 'captions') {
    const translation = opts.translation ? fs.readFileSync(opts.translation, 'utf8') : null;
    const pack = buildCaptions(goal, { translation });
    if (opts.out) {
      fs.mkdirSync(opts.out, { recursive: true });
      const files = {
        'captions.md': renderCaptionMarkdown(pack),
        'captions.srt': renderSrt(pack),
        'captions.vtt': renderVtt(pack),
        'captions.txt': renderBilingualText(pack),
        'captions.json': JSON.stringify(pack, null, 2) + '\n',
      };
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(opts.out, name), content);
        process.stdout.write(`wrote ${path.join(opts.out, name)}\n`);
      }
      return 0;
    }
    const formats = {
      markdown: () => renderCaptionMarkdown(pack),
      srt: () => renderSrt(pack),
      vtt: () => renderVtt(pack),
      text: () => renderBilingualText(pack),
      json: () => JSON.stringify(pack, null, 2) + '\n',
    };
    if (!formats[opts.format]) throw new Error(`unknown captions format: ${opts.format} (use markdown|srt|vtt|text|json)`);
    process.stdout.write(formats[opts.format]());
    return 0;
  }
  if (sub === 'gate') {
    const result = checkDraft(goal, { disclosures: opts.disclosures });
    if (opts.out) {
      fs.mkdirSync(opts.out, { recursive: true });
      const files = {
        'gate.md': renderGateMarkdown(result),
        'gate.json': JSON.stringify(result, null, 2) + '\n',
      };
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(opts.out, name), content);
        process.stdout.write(`wrote ${path.join(opts.out, name)}\n`);
      }
      return result.ready ? 0 : 1;
    }
    const formats = {
      markdown: () => renderGateMarkdown(result),
      json: () => JSON.stringify(result, null, 2) + '\n',
    };
    if (!formats[opts.format]) throw new Error(`unknown gate format: ${opts.format} (use markdown|json)`);
    process.stdout.write(formats[opts.format]());
    return result.ready ? 0 : 1;
  }
  if (sub === 'post') {
    const result = buildPostingPack({
      title: opts.title || '', titleZh: opts.titleZh || '',
      body: opts.file ? goal : inline,
      bodyZh: opts.fileZh ? fs.readFileSync(opts.fileZh, 'utf8') : '',
      hashtags: opts.hashtags, platforms: opts.platforms,
      disclosures: opts.disclosures, link: opts.link || '', schedule: opts.schedule || '',
    });
    if (opts.out) {
      fs.mkdirSync(opts.out, { recursive: true });
      const files = {
        'posting-pack.md': renderPostingMarkdown(result),
        'posting-pack.json': JSON.stringify(result, null, 2) + '\n',
      };
      for (const pack of result.packs) files[`${pack.platform}.txt`] = `${pack.title}\n\n${pack.caption}\n`;
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(opts.out, name), content);
        process.stdout.write(`wrote ${path.join(opts.out, name)}\n`);
      }
      return result.ready ? 0 : 1;
    }
    const formats = {
      markdown: () => renderPostingMarkdown(result),
      json: () => JSON.stringify(result, null, 2) + '\n',
    };
    if (!formats[opts.format]) throw new Error(`unknown post format: ${opts.format} (use markdown|json)`);
    process.stdout.write(formats[opts.format]());
    return result.ready ? 0 : 1;
  }
  const brief = compileGoal(goal, opts);
  if (opts.out) {
    fs.mkdirSync(opts.out, { recursive: true });
    for (const [name, content] of Object.entries(renderAll(brief))) {
      fs.writeFileSync(path.join(opts.out, name), content);
      process.stdout.write(`wrote ${path.join(opts.out, name)}\n`);
    }
    return 0;
  }
  const formats = {
    markdown: () => renderMarkdown(brief),
    json: () => JSON.stringify(brief, null, 2) + '\n',
    prompt: () => renderPrompt(brief),
    agents: () => renderAgentsMd(brief),
    content: () => renderContentBrief(brief),
    all: () => Object.entries(renderAll(brief)).map(([n, c]) => `===== ${n} =====\n${c}`).join('\n'),
  };
  if (!formats[opts.format]) throw new Error(`unknown format: ${opts.format}`);
  process.stdout.write(formats[opts.format]());
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(); }
  catch (e) { process.stderr.write(`error: ${e.message}\n`); process.exitCode = 2; }
}
module.exports = { parseArgs, main };
