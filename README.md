# Goal Compiler

**Messy human goal in → brief a human can approve and an AI can execute out.**
For AI chatting, AI coding, and AI content creation. Zero dependencies, no API key, nothing leaves your machine.

> Parts 1–6 of a 14-part build combining a **Goal Compiler** with a **Creator Proof Studio**. See roadmap below.

## Who is this for?

- People who use AI daily but get vague results from vague goals ("make something good soon")
- Developers handing work to coding agents (Claude Code, Cursor, Codex, Qoder…)
- Creators making AI-assisted content who need claims sourced before scripting
- Anyone switching between AI tools and re-explaining the same goal

## Why?

AI output quality is capped by goal quality. A compiled brief forces the missing pieces into the open — audience, deadline, deliverables, acceptance tests, safety limits, open questions — *before* the AI starts, so the human approves a plan instead of fixing a mess.

## Use cases

1. **Coding:** `goal-compiler "build a cert expiry checker"` → structured brief + `AGENTS.md` your coding agent follows, with tests and approval gates built in.
2. **Content:** `goal-compiler "make todays video about fake AI skills"` → script brief with hook formula and a claim/source table to fill before scripting.
3. **Chat:** `goal-compiler "explain subnetting, I am a beginner"` → ready-to-paste prompt with format, evidence, and honesty rules.
4. **Safety:** paste a goal containing an API key by accident → it is redacted from every output, with a rotate-it warning.

## Quick start

Requires Node.js ≥ 18. No install step for local use:

```bash
node bin/goal-compiler.js "build a github cli tool in javascript with tests"
node bin/goal-compiler.js --file examples/content-goal.txt --format content
node bin/goal-compiler.js "make a video about X" --audience "students" --deadline "tomorrow 8am" --out ./brief
echo "আমি একটি ভিডিও বানাতে চাই" | node bin/goal-compiler.js --stdin --format json
```

Options: `--type coding|content|chat|auto`, `--audience`, `--deadline`, `--constraint` (repeatable), `--format markdown|json|prompt|agents|content|all`, `--out <dir>`, `--file`, `--stdin`.

Outputs: `brief.json` (machine-readable), `brief.md` (human), `prompt.txt` (paste into any AI chat), plus `AGENTS.md` for coding or `content-brief.md` (claim/source table) for content.

## Part 2 — Claims ledger

Paste a draft script/post; get every factual claim listed with a publish gate:

```bash
node bin/goal-compiler.js claims --file examples/claims-draft.txt
node bin/goal-compiler.js claims --file draft.txt --format csv --out ./ledger
```

- Extracts statistic / date / comparison / causal / assertion claims; skips questions, opinions, instructions
- Flags absolute wording ("first", "best", "every"), numbers and dates to copy exactly
- Every claim starts **unproven** (hedged wording like "reportedly" starts **suspected**)
- Publish gate stays **NOT READY** until each claim has a source and none is unproven
- A hedged claim can never be upgraded to proven by attaching a source — suspected ≠ proven
- Library: `createLedger`, `attachSource(ledger, 'C1', {source, date, confidence})`, `auditLedger`

## Part 3 — Hook scorer + script structure checker

Score a short-form script before recording it:

```bash
node bin/goal-compiler.js hook --file examples/script-draft.txt
node bin/goal-compiler.js hook "Why did 3 of your logins fail before one worked?"
```

- Hook scored 0–100 with explainable checks: opening length (4–14 words), question/tension, one specific detail, who it touches, payoff withheld, no weak opener ("in this video…"), no clickbait/absolutes
- Whole-script checks: payoff leaking into the first third, closing question must be open-ended (yes/no is flagged), sentences over 25 words (caption-hard), estimated spoken length vs target
- Verdict `READY` / `NEEDS WORK` with a fix-first list; secrets in the draft are redacted from output
- Library: `scoreHook(text)`, `checkScript(text, {targetSeconds})`, `extractHook(text)`
- Honest limit: it scores structure, not truth — a strong hook on an unproven claim is still blocked by the Part 2 claims gate

## Part 4 — Caption timing + bilingual caption pack

Turn a finished script into timed captions, Chinese on top and English underneath (or EN/BN):

```bash
node bin/goal-compiler.js captions --file examples/caption-script-zh.txt --translation examples/caption-script-en.txt --format srt
node bin/goal-compiler.js captions --file script.txt --out ./captions   # .md .srt .vtt .txt .json
```

- Splits sentences into readable cues (≤42 chars EN/BN, ≤20 ZH), times each from speaking rate (EN 2.5 words/s, BN 2.2, ZH 4 chars/s), flags too-fast / too-long / over-long cues
- Pairing is **sentence-for-sentence**: the translation is split inside its own sentence's cues, so it can never drift onto the wrong sentence; a count mismatch is flagged, never padded
- Exports SRT, WebVTT, plain two-line text and a markdown report with a `READY` / `NEEDS WORK` verdict
- Library: `buildCaptions(text, {translation, startAt, gap, maxChars})`, `renderSrt`, `renderVtt`
- Honest limits: timing is estimated, not measured from audio — check it against the real voiceover. It pairs your translation; it does not translate.

## Part 5 — Disclosure + fact-safety gate

Last check before publishing a script or post:

```bash
node bin/goal-compiler.js gate --file examples/gate-draft.txt --ai-visuals
node bin/goal-compiler.js gate --file draft.txt --ai-visuals --ai-voice --out ./gate
```

- Declare what applies (`--ai-visuals`, `--ai-voice`, `--ai-script`, `--ai-translation`, `--sponsored`); the gate blocks if the draft has no matching disclosure line, and prints a ready-to-paste disclosure pack in English, Chinese and Bangla
- Blocks overclaiming wording: suspected presented as proven, accessed/exposed stated as stolen/leaked, scheduled/processing stated as live, downloads stated as victims, "no evidence" stated as proof of safety — honest negations ("exposed, not stolen", "scheduled, not live yet") pass
- Blocks statistic/date claims with no source marker in the draft, and any possible secret pasted into it (redacted, never echoed)
- Exit code 1 when NOT READY, so it can gate a publish script or CI step
- Library: `checkDraft(text, {disclosures})`, `buildDisclosure(kinds, lang)`, `renderGateMarkdown`
- Honest limit: it checks wording and disclosure, not truth — a READY verdict does not prove any claim; Part 2 tracks the sources

## Part 6 — Posting pack generator per platform

One approved draft in, copy-ready packs out — Facebook, Instagram, LinkedIn (English) and Bilibili, Douyin, Xiaohongshu/RedNote, Kuaishou (Chinese):

```bash
node bin/goal-compiler.js post --title "Suspected is not proven" --title-zh "怀疑不等于证实" \
  --file examples/posting-caption-en.txt --file-zh examples/posting-caption-zh.txt \
  --platforms facebook,instagram,bilibili,douyin,xiaohongshu,kuaishou \
  --hashtags "cybersecurity,soc,网络安全" --ai-visuals \
  --schedule "2027-01-02 08:00 Asia/Shanghai" --out ./posting-pack
```

- Per platform: title with character count, caption with the Part 5 disclosure line appended in that platform's language (so it cannot be forgotten), hashtags normalised/deduped and capped (dropped ones are reported, e.g. Kuaishou's 4), and a posting checklist (final file not preview, verify timezone, verify actually live, record the live link)
- Every caption runs through the Part 5 gate first: suspected-as-proven, exposed-as-stolen, scheduled-as-live and secrets block the whole pack; exit code 1 when NOT READY
- `--out` writes `posting-pack.md`, `posting-pack.json` and one copy-paste `.txt` per platform
- Library: `buildPostingPack({title, titleZh, body, bodyZh, hashtags, platforms, disclosures, link, schedule})`, `normalizeHashtags`
- Honest limits: it posts nothing and translates nothing — missing Chinese text is flagged, never filled in. Length/hashtag caps are conservative pack defaults, not a promise about current platform limits; verify on upload. Overlong titles/captions block instead of being silently truncated.

As a library:

```js
const { compileGoal, renderPrompt } = require('./src/compiler');
const brief = compileGoal('make a douyin video with captions', { deadline: 'tomorrow 8am' });
console.log(renderPrompt(brief));
```

## Example output (abridged)

```
# Goal Brief
**Goal:** make todays video about fake AI skills malware, english for facebook…
- **Type:** content
## Deliverables
- Hook-first script with payoff withheld
- Claim/source table (every fact sourced or labelled unproven)
## Open questions (answer before starting)
- What length / format (e.g. 45s short, 800-word post)?
- What sources prove the factual claims?
```

## Honest limits

- Deterministic rules, not an LLM: type/language detection is keyword- and script-based (EN/BN/ZH) and can be wrong — `--type` overrides it, low confidence is warned.
- It compiles the goal; it does not do the work or judge quality. The claims ledger extracts and gates claims — it does not verify them; a human attaches real sources.
- Secret redaction catches common key shapes only; it is a safety net, not a guarantee. Never paste real secrets into prompts.
- Open questions are templates per type, not understanding of your specific situation.

## Roadmap — parts 2–14

| Part | Adds |
|---|---|
| 2 | ✅ Claims ledger: extract claims, attach sources/dates/confidence |
| 3 | ✅ Hook scorer + script structure checker |
| 4 | ✅ Caption timing + bilingual caption pack (EN/CN/BN) |
| 5 | ✅ Disclosure + fact-safety gate (suspected ≠ proven) |
| 6 | ✅ Posting pack generator per platform |
| 7 | Adapters: export briefs for Claude / Cursor / Codex / Qoder / ChatGPT |
| 8 | Web demo (paste goal → brief, in-browser) |
| 9 | MCP server so AI tools can call the compiler themselves |
| 10 | GitHub Action: compile + gate PRs/issues on brief quality |
| 11 | Evidence checker: verify "done" claims against files/tests/links |
| 12 | Handoff packet: redacted state transfer between AI tools |
| 13 | Docs, examples gallery, release |
| 14 | Marketplace listing + launch |

## Development

```bash
npm test   # node:test, zero dependencies
```

## License

MIT
