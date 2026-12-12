# EdgeCut Agent

**The on-device AI editing worker for creators.**

A specialized AI agent that takes a creator's raw short video plus a brand brief,
and produces a publish-ready 9:16 clip — with the edit running **on the creator's
own device**, a plain-language changelog of every change, a verifiable provenance
record, an automatic AI disclosure, and a human approve/redo gate.

The platform never stores the media and never renders it in the cloud. It only
brokers the job and verifies the result.

---

## What this is

| | |
|---|---|
| **Track** | Specialized AI Agents |
| **Planner** | MiniMax (`MiniMax-M2.5`), via its Anthropic-compatible endpoint |
| **Editor** | `ffmpeg.wasm`, running **in the browser** |
| **Verifier** | Deterministic. No model is involved. |
| **Stack** | Next.js 16 · React 19 · TypeScript · Tailwind · Zod |

---

## The one thing worth watching

**The video never leaves the browser.**

The planner receives the *brief* — a few hundred characters of text — and the
clip's *measured facts* (duration, dimensions). It never receives the media.
The edit is executed by `ffmpeg.wasm` inside the creator's tab, on their CPU.
The result is a local blob URL.

Open the Network tab while it runs. The largest request body in the whole
session is the brief. There is no upload of the media anywhere, because there
is no endpoint that could accept one.

```bash
npm run dev   # then open the page and drop a clip
```

---

## The pipeline

```
brief + raw clip
      │
      ▼
[1] PLANNER   (MiniMax, server-side)
      │  brief + measured facts → strict EDIT PLAN JSON
      │  malformed plans are rejected by field path, not ignored
      ▼
[2] EDITOR    (ffmpeg.wasm, CLIENT-side, on-device)
      │  centre-crop to 9:16 · burn captions · watermark · AI disclosure
      │  → edited clip + CHANGELOG
      ▼
[3] VERIFIER  (deterministic, NO LLM)
      │  aspect ratio · safe zone · watermark · letterbox · duration · disclosure
      │  → PASS/FAIL + PROVENANCE RECORD
      ▼
[4] HUMAN GATE
       creator APPROVES, or REDO (cap 3 iterations)
```

---

## Why the verifier has no model in it

Because a model can be talked round and a rule cannot.

Every check is a measurement against a stated rule, and **every check is proven
able to go red**. `tests/verifier.test.mjs` mutates one fact at a time away
from the passing state and asserts the verdict flips:

```
MUTANT aspect_ratio: a 16:9 output is rejected
MUTANT safe_zone:    text outside the safe area is rejected
MUTANT watermark:    a foreign platform watermark is rejected
MUTANT letterbox:    black bars are rejected
MUTANT duration:     a clip over the platform limit is rejected
MUTANT disclosure:   a clip with no AI disclosure is rejected
```

A check that cannot fail is not a check. If a measurement was never taken, the
verdict is `fail` with `unverifiable: true` — never a pass. An unmeasured fact
that silently passes is a fake gate.

```bash
npm test        # 33 tests
npm run typecheck
npm run build
```

---

## The AI disclosure

Every frame carries:

> **Video ini dibuat dengan bantuan AI.**

and the caption line reads:

> **Konten ini dibuat dengan bantuan AI.**

Indonesia's **Permendag 19/2026 Article 47** requires a merchant to inform
consumers about content generated, displayed, recommended or promoted using AI,
and prescribes **no** specific wording, icon, size or placement. So what
matters is that the disclosure is present and legible — not the exact sentence.
The burn-in is applied to **every frame**, not just the first, because a
first-frame-only burn-in dies on a re-crop.

There is **no publish button**. The terminal state is *approved* — the creator
posts it by hand, and sets the platform's own AI label themselves.

---

## The provenance record

The artefact that travels with the clip:

```json
{
  "clip_id": "seraya-kopi-promo-12-ribu",
  "created_utc": "2026-12-12T17:04:11.902Z",
  "edited_by": "hybrid",
  "agent_version": "edgecut-agent/0.1.0",
  "tool_chain": ["planner:minimax", "editor:ffmpeg.wasm", "verifier:deterministic"],
  "verification": {
    "passed": true,
    "checks": { "aspect_ratio": true, "safe_zone": true, "watermark": true, "letterbox": true, "duration": true, "disclosure": true },
    "reasons": ["aspect_ratio: pass — 1080x1920 (ratio 0.5625)", "..."]
  },
  "ai_edited_label": true,
  "disclosure_text": "Video ini dibuat dengan bantuan AI.",
  "human_approved_by": "creator@this-device",
  "approval_utc": "2026-12-12T17:04:22.118Z",
  "signature": "9f2c…"
}
```

The signature is a **SHA-256 over the canonical JSON** of the record. It is
tamper-evidence, not secret-key signing: anyone holding the record can verify
it has not been edited since it was written.

The `tool_chain` names what actually ran. If the planner was unreachable and a
deterministic fallback produced the plan, the record says
`planner:fallback` — never `planner:minimax`. A fallback that pretends to be
the model is a lie this record exists to prevent.

---

## Data contracts

Strictly typed and validated at every boundary. The plan schema is
`.strict()`: an unexpected key is a **rejection**, not a silently ignored
field.

```ts
type EditPlan = {
  brief_id: string;
  target: { aspect_ratio: '9:16'; width: 1080; height: 1920; max_duration_s: number };
  hook: { start_s: number; end_s: number; reason: string };
  segments: { start_s: number; end_s: number; action: 'keep' | 'cut' | 'reorder' }[];
  captions: { t_s: number; text: string; style: 'bold-top' | 'bold-center' | 'lower-third' }[];
  framing: { mode: 'center_crop' | 'smart'; safe_zone_pct: number };
  watermark: { enabled: boolean; text: string; position: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' };
  rationale: string;
};
```

A rejected plan names the field that failed, and that string is fed back into
the redo loop as the creator's feedback.

---

## Why MiniMax

Measured, not assumed. On MiniMax's OpenAI-compatible endpoint the model emits
its reasoning **inline in the `content` field**, which corrupts the JSON. On
its Anthropic-compatible endpoint (`/anthropic/v1/messages`) the reasoning
arrives as a separate `thinking` block and the `text` block is clean,
parseable JSON — with `stop_reason` and usage counters intact, so a truncated
plan is detectable rather than silently unparseable.

The key is read from the server environment. It never reaches the browser and
never enters this repository.

```bash
MINIMAX_API_KEY=...   # server-side only
PLANNER_MODEL=MiniMax-M2.5   # optional
```

---

## Positioning

This is **not** an AI video editor. CapCut is free and dominant in Indonesia,
and the creator-side cost of producing a clip is effectively zero — so no
product can charge a creator for production.

The wedge is a **new worker type in a creator pool**: brand-funded,
creator-pays-Rp0. The brand's clip budget also buys the edit. The edit itself
is brief-conditioned, and the result carries a proof artefact.

---

## Project layout

```
src/
  app/
    page.tsx              the demo
    api/plan/route.ts     the planner endpoint (brief + facts in, plan out)
  lib/
    contract.ts           the three data contracts (Zod)
    plan.ts               plan validation + semantic checks
    planner.ts            the MiniMax call + the honest fallback
    layout.ts             where every piece of text lands on the frame
    editor.ts             ffmpeg.wasm on-device editing
    verifier.ts           the deterministic checks (no model)
    provenance.ts         the signed record
tests/
  verifier.test.mjs       negative controls — every check proven able to go red
  plan.test.mjs           negative controls — every mutant plan rejected
scripts/
  e2e.mjs                 drives the real page in a real browser
```

---

## Licence

MIT.

## Measured on-device render (Chrome, 2026-12-12)

From `/ffmpeg-test.html`, the same filter chain the app runs:

| step | time |
|---|---|
| wrapper script loaded | 333ms |
| core blobs fetched (31MB wasm, CDN) | 520ms |
| core loaded | 683ms |
| sample fetched + written | 726ms |
| font written | 734ms |
| A: probe only | 897ms |
| B: crop + scale + encode 1s | 3382ms |
| C: + drawtext | 5821ms |
| D: **the full app chain** | **14007ms** |
| output read (2.7MB) | 14009ms |

**The whole edit takes about 14 seconds** in the browser. The plan step adds
roughly 3–5 seconds for the model call.

One bug this caught: writing the font to `/fonts/Roboto-Bold.ttf` fails with
"FS error" — ffmpeg's in-memory filesystem does not create intermediate
directories on write. The font goes to the filesystem root instead.

## Verified end to end (Chrome, 2026-12-12, production)

The deployed app at `edgecut-agent.vercel.app` was driven through the whole
pipeline in a real browser:

| stage | result |
|---|---|
| plan | MiniMax M2.5 returned a valid plan — `planner:minimax` |
| edit | ffmpeg.wasm rendered 1080x1920 in ~14s, in the tab |
| verify | **PASS — 7 checks** |
| approve | provenance record signed and rendered |

The verification panel, measured:

```
aspect_ratio      1080x1920 (ratio 0.5625)
safe_zone         all text inside the safe area
brand_watermark   brand watermark present
letterbox         no letterbox detected
duration          8.00s
disclosure        disclosure present
foreign_watermark no foreign platform watermark
```

Every one of those is a measurement of the rendered file, not a restatement
of the plan. See the commit message for how three of them were wrong first.
