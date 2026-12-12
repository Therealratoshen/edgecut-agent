# lablab submission copy — EdgeCut Agent

Everything below is written to paste straight into the lablab form.
Character counts are noted because the form enforces limits.

---

## Project title

```
EdgeCut Agent — the on-device AI editing worker for creators
```

*63 characters.*

---

## Short description

```
A specialized AI agent that edits a creator's raw clip into a publish-ready
9:16 video — on the creator's own device. ffmpeg.wasm does the cut in the
browser, so the footage never leaves the machine. You get a plain-language
changelog, a deterministic PASS/FAIL check, a signed provenance record, an
automatic AI disclosure, and a human approve/redo gate. Brand-funded,
creator-pays-Rp0.
```

*380 characters.* The lablab short-description field has historically accepted
300–500 characters — **check the live form and trim to its exact limit before
submitting.** If it is 300, use the fallback below.

### Fallback (299 characters)

```
A specialized AI agent that edits your raw clip into a publish-ready 9:16
video — in your own browser, via ffmpeg.wasm. The footage never leaves your
machine. You get a changelog, a deterministic PASS/FAIL check, a signed
provenance record, an AI disclosure, and a human approve gate.
```

---

## Long description

```
EdgeCut Agent is a specialized AI agent that turns a creator's raw short video
plus a brand brief into a publish-ready 9:16 clip.

THE PROBLEM
CapCut is free and is the default editor for Indonesian nano-creators, and
every AI-clipping competitor (OpusClip $0, Klap $14.50/mo, Buffer, Metricool)
bills in a foreign currency. So the creator-side cost of producing a clip is
effectively zero — no product can charge a creator for production. The
interesting question is not "can we edit". It is "who pays, and what proves
it worked".

THE INSIGHT — a new worker type in a creator pool
Not an editor. An editing worker claims a job the way a creator claims a
clip: claim → work → submit → review. The brand's clip budget also buys the
edit, so the creator pays Rp0.

HOW IT WORKS — four stages, and only one of them uses a model
1. PLANNER (MiniMax M2.5, server-side) turns the brief and the clip's
   measured facts into a strict EDIT PLAN. A malformed plan is rejected by
   field path and fed back into the redo loop, not ignored.
2. EDITOR (ffmpeg.wasm, in the browser) executes that plan on the creator's
   own CPU: centre-crop to 9:16, burn captions, add a watermark, and burn the
   AI disclosure into every frame. Nothing uploads.
3. VERIFIER (deterministic, no model) measures the rendered file — aspect
   ratio, safe zone, watermark, letterbox, duration, disclosure — and
   returns PASS/FAIL with reasons.
4. HUMAN GATE. The creator approves or redoes, up to 3 iterations.

WHY IT IS ORIGINAL
This event built trust layers. We build the artefact. Receipts, certificates,
hash-chained logs, deterministic verifiers and human gates are now a genre
across ten-plus entries; none of them touch video, creators, or a browser as
the production surface. We do — and the proof is the file itself.

THE PRIVATE-FIRST CLAIM IS LITERALLY TRUE
The planner receives the brief — a few hundred characters of text — and four
measured numbers. It never receives the media. The edit runs in the creator's
tab. Open the Network tab while the demo runs: the largest request body in
the whole session is the brief. There is no endpoint that could accept an
upload, because there is no endpoint for media at all.

VERIFIABLE PROVENANCE
Every returned clip ships with a provenance record: the tool chain that
produced it, the exact checks that passed, the AI disclosure text, who
approved it, and when — signed with a SHA-256 over the canonical JSON, so
anyone holding it can verify it has not been edited. If the planner was
unreachable and a deterministic fallback produced the plan, the record says
"planner:fallback", never "planner:minimax". A fallback that pretends to be
the model is exactly what this record exists to prevent.

COMPLIANCE, BUILT IN
Every frame carries "Video ini dibuat dengan bantuan AI." — burned into every
frame, not just the first, because a first-frame burn-in dies on a re-crop.
Permendag 19/2026 Article 47 requires a merchant to inform consumers about
AI-generated content and prescribes no wording, so what matters is that the
disclosure is present and legible. TikTok requires labelling of significantly
edited realistic content. There is no publish button: the terminal state is
approved, for the creator to post by hand.

THE CHECKS CAN GO RED
Every verifier check is proven able to fail by a mutation test: one fact is
moved away from the passing state and the verdict must flip. A check that
cannot fail is not a check. 33 tests in the repo.

BUSINESS MODEL
Brand-funded, creator-pays-Rp0. The platform's revenue is a brand-side
service fee, collected off-platform and recorded afterwards; the creator keeps
the full clip rate. We broker and verify, we never hold the money.

ROADMAP
Now: one editing worker, one brief-conditioned cut, one honest proof
artefact. Next: multi-runner routing, a versioned trend library, a durable
job queue with leases — a lost runner must never strand a job. Later: a
marketplace of editing workers, with trust, payment, IP and quality review
each behind its own decision record.

Stack: Next.js 16, React 19, TypeScript, Tailwind, Zod, MiniMax M2.5,
ffmpeg.wasm.
```

---

## Technology tags

```
Next.js
React
TypeScript
Tailwind CSS
MiniMax
ffmpeg.wasm
WebAssembly
Zod
Vercel
```

Pick the tags the form offers. If "Specialized AI Agents" is a category
rather than a tag, it is the **Category / Track** field below.

---

## Category / track

```
Specialized AI Agents
```

---

## Demo application platform

```
Vercel
```

---

## Application URL

```
https://edgecut-agent.vercel.app
```

---

## GitHub repository

```
https://github.com/Therealratoshen/edgecut-agent
```

*(public, so judges can read the code)*

---

## Team

Every member must be registered individually on lablab, and you must be on a
team to submit. **Filbert Henrico — register this account on lablab first.**

---

## Cover image

16:9. `deck/cover.png` in this repo — the lit device on a dark stage, showing
the real rendered clip with the caption, the brand watermark and the AI
disclosure burned in by the pipeline.

---

## Demo video

`video/EdgeCut-Agent-demo.mp4` — 1920x1080, 84 seconds, H.264.

It is assembled from real artefacts, not re-drawn:

| scene | what it shows |
|---|---|
| Title | the deck's opening frame |
| Problem | why editing is free, and what that means |
| Insight | worker-in-the-pool, and the four-stage pipeline |
| The artefact | **the actual clip the on-device pipeline rendered**, playing |
| Private-first proof | the request list captured from a real run — largest body 144 bytes |
| Verification | the seven checks with their measured values |
| Provenance | the record the app actually signed |
| Competitive analysis | what this event built, and where we differ |
| Market &amp; business value | the four jobs, the Rp0 model |
| Close | roadmap and the ask |

The one scene with real motion is the edited clip. Everything else is a
rendered frame of a real screen or a real slide.

---

## Checklist before submitting

- [ ] Exact submission deadline confirmed **in the lablab dashboard** (the
      public page countdown renders `00:00` and is not reliable).
- [ ] Every team member registered individually on lablab.
- [ ] Application URL opens and the demo runs end to end.
- [ ] GitHub repo is **public**.
- [ ] Demo video uploaded — `video/EdgeCut-Agent-demo.mp4`, 84 seconds,
      showing ALL features: the real edited clip, the seven checks, the
      provenance record, and the request log that proves nothing was uploaded.
- [ ] Slide deck uploaded as **PDF**.
- [ ] Cover image uploaded, cropped **16:9**.
- [ ] Short description trimmed to the form's exact character limit.
- [ ] Technology + category tags set.
- [ ] Submitted **before** the deadline — there is only a 5-minute grace
      period, and only the organisers can extend it.
