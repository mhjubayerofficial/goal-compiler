#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { compileGoal, renderMarkdown, renderPrompt, renderAgentsMd, renderContentBrief, renderAll } = require('../src/compiler');

const HELP = `goal-compiler — compile a messy human goal into a brief humans approve and AI can execute.

Usage:
  goal-compiler "make a video about X" [--type coding|content|chat|auto]
  goal-compiler --file goal.txt [--audience "..."] [--deadline "..."]
  echo "build an app" | goal-compiler --stdin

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
  const opts = { constraints: [], format: 'markdown', type: 'auto' };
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
    else if (a.startsWith('--')) throw new Error(`unknown option: ${a}`);
    else positional.push(a);
  }
  opts.goal = positional.join(' ');
  return opts;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) { process.stdout.write(HELP); return 0; }
  let goal = opts.goal;
  if (opts.file) goal = fs.readFileSync(opts.file, 'utf8');
  else if (opts.stdin || !goal) goal = fs.readFileSync(0, 'utf8');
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
