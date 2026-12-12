# Demo video script — EdgeCut Agent

**Under 5 minutes.** The rubric requires the video to show **all** features.
Record at 1920×1080, 30fps, silent (or with a voiceover — the timeline below
assumes no voiceover, and says where a line goes if you add one).

---

## Shot list

### 0:00–0:20 — Problem

> A creator with raw footage and a brand brief. Open on the demo page, empty
> drop zone.
>
> *Voiceover: "Creators spend hours editing a clip that a brand will pay them
> for. But CapCut is free, and every AI editing tool uploads the raw footage
> to someone's server."*

### 0:20–0:40 — Value prop

> Pan down the page to the brief field, showing the sample brief.
>
> *Voiceover: "EdgeCut Agent is a new kind of worker. It runs on the creator's
> own device. The brand funds it, so the creator pays nothing."*

### 0:40–0:50 — The private-first proof (do this FIRST, before anything else)

> Open DevTools → **Network** tab. Clear it.
>
> *This shot matters. The whole claim is that the media never leaves the
> device, and the Network tab is the proof a judge can verify themselves.*

### 0:50–1:05 — Drop the clip

> Click "No clip handy? Try an 8-second sample →".
> The raw 16:9 clip loads into the player.
>
> *Point out the aspect ratio: 1280×720, landscape. It has to become 9:16.*

### 1:05–1:20 — The plan

> Click "Plan and edit on this device".
> The plan panel appears on the right: hook, segments, captions, framing,
> watermark.
>
> *Optional: expand the JSON so the judge sees the strict schema. This is the
> "Application of technology" moment — show the actual structure.*

### 1:20–2:00 — The edit, in the browser

> The progress bar runs. **This is the money shot — do not cut it.**
>
> While it renders, say:
> *"Right now, ffmpeg is running in this tab, on this machine. The raw footage
> is being cropped, captioned and watermarked without ever being uploaded."*
>
> **Cut to the Network tab for two seconds.** Show the request list:
> a GET for the sample, a POST to /api/plan with 144 bytes, and the wasm core
> from the CDN. **No request carries the media.** Come back to the page.

### 2:00–2:15 — The result

> The output video appears. Play it. It is 1080×1920, vertical.
> Show the burned caption, the watermark, and the Indonesian disclosure.

### 2:15–2:45 — The changelog and the verifier

> Scroll to "What the agent changed" — the list of reframe, cut, caption,
> watermark, disclosure, duration.
>
> Then scroll to "Deterministic verification": **PASS**, with all six checks
> green and each one showing its measured value.
>
> *Voiceover: "The checks are ordinary code. No model is involved, so no model
> can talk the verdict round."*

### 2:45–3:05 — The disclosure

> Scroll to "The AI disclosure". The two house strings.
>
> *Voiceover: "Every frame carries the AI disclosure, burned in — not just the
> first frame, because a first-frame burn-in dies on a re-crop."*

### 3:05–3:30 — Approve

> Scroll to the human gate. Click **Approve**.
> The provenance record appears.
>
> Scroll slowly through it: tool chain, verification, the disclosure text, the
> approver, the timestamp, the signature.

### 3:30–3:50 — Redo

> Type into the feedback box: *"make the caption shorter"*.
> Click **Redo**. The iteration counter goes to 2, the agent re-plans, the
> clip re-renders.
>
> *This is the loop — show it works and that the cap is 3.*

### 3:50–4:20 — Why it is different

> Back to the top of the page. Show the "What left this device" panel —
> the list of every request the page made.
>
> *Voiceover: "This event built trust layers — receipts, certificates,
> human gates. We build the artefact. The proof is the file itself: a
> publish-ready clip, a changelog of what changed, a deterministic verdict,
> and a signed record that travels with it."*

### 4:20–4:40 — Business model and roadmap

> Cut to the pitch deck, slides 2, 6, and 8:
> the free-market problem, the brand-funded Rp0 model, and the roadmap.
>
> *Voiceover: "Editing is free, so nobody can charge a creator for production.
> The brand's clip budget also buys the edit. The creator keeps the full clip
> rate."*

### 4:40–4:50 — Close

> Back to the live demo. The finished vertical clip playing.
>
> *Voiceover: "EdgeCut Agent. The editing agent that runs on the creator's
> device."*
>
> End card: `edgecut-agent.vercel.app` · `github.com/Therealratoshen/edgecut-agent`

---

## Recording notes

- **Do not fake the render.** Let it run in real time. The judge should see
  the progress bar and the Network tab filling up. A sped-up or pre-rendered
  clip breaks the one claim the whole entry rests on.
- **Have the sample clip ready.** The "try a sample" button is the reliable
  path — no file dialog, no hunting for a video.
- **Clean the Network tab** right before the edit, so the request list is
  short and readable.
- **Zoom the Network tab** so the POST body size is legible.
- If the demo machine renders slowly, say so out loud: *"this is running
  single-threaded in wasm on a browser tab — that's the point."*
- Keep the total under 5:00. The rubric docks below 3 minutes, so aim for
  4:30–4:50.
