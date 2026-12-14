# Higgsfield generation brief — round 1 (Market City)

Decisions from 2026-12-10 (see `higgsfield-asset-plan.md` for the full mapping):

- **Order:** the Market City portfolio reveal first, then the other Market City stills. Trading Universe is skipped for now.
- **Budget:** a test round of about 150 of the 1,010 credits: drafts first, finals only for chosen shots.
- **Look:** reimagined as a **photoreal tilt-shift miniature** of **New York** (Lower Manhattan).
- **Colour:** neutral city. Green and red appear only where they mean up or down.
- **Camera:** slow aerial dolly that ends on a stable frame.
- **Format:** 16:9 only.
- **Use:** the portfolio only. The card shows a poster and plays the clip on hover or focus. Market City itself is unchanged.

Every output is **illustrative**: it shows no real market data. Label it as such wherever it
is used.

## References

These come from the capture set (`market-city-references.zip`, `market-city-references-summer.zip`):

| Ref | File | Used for |
|---|---|---|
| R1 | `newyork-bull-summer-wide.png` | Layout and composition of the master still |
| R2 | `newyork-bull-summer-close.png` | The tower cluster and its proportions |
| R3 | `newyork-night-summer-wide.png` | The night still |
| R4 | `newyork-bear-summer-wide.png` | The bear still (mood only) |

## Pipeline

Stills come first, because they are cheap and each one fixes the look before any video
credits are spent. GPT Image 2.6 and Seedance 2.5 are both marked "unlim" on the plan,
which may mean they cost nothing on Plus; check this in the first call.

| Step | Model | Settings | Count | Purpose |
|---|---|---|---|---|
| S1 | GPT Image 2.6 | 16:9, 1k, quality low, refs R1 + R2 | batch 4 | Explore the master still |
| S2 | GPT Image 2.6 | 16:9, 4k, quality high, refs = chosen S1 + R1 | 1 | Final master still: the poster and the video's first frame |
| V1 | Seedance 2.5 | `omni_reference`, `start_image` = S2, 5 s, `draft: true` (480p), no audio | 2–3 | Test the dolly motion |
| V2 | Seedance 2.5 | `draft_job_id` = chosen V1, 1080p, bitrate high | 1 | Final reveal clip |
| S3 | GPT Image 2.6 | 16:9, 2k, high, ref = S2 (+ R3 / R4) | 1 each | Bull, bear, night and blueprint variants of the master |

Fallback for V1 if Seedance's motion is weak: Cinema Studio Video 3.0, `start_image` = S2,
720p, genre `auto`, audio off.

## Prompts

### S1 / S2 — master still

> Photoreal tilt-shift photograph of a miniature model of Lower Manhattan's financial
> district, seen from a high three-quarter aerial angle like the reference. Clusters of
> glass and stone skyscrapers on a peninsula, surrounded by calm blue-grey water, with
> smaller pastel low-rise blocks, streets and a few trees on the surrounding islands. Strong
> tilt-shift depth of field: the central towers are sharp and the edges of the frame fall
> softly out of focus. Soft late-morning daylight, gentle shadows, realistic glass
> reflections. Neutral materials: warm stone, pale concrete, clear and slightly tinted
> glass. A small number of towers carry a subtle emerald-green tint in their glass. Keep
> the reference's layout, the water channels and the position of the tallest towers. No
> text, signs, logos, charts, numbers, people or vehicles in focus. Clean, calm,
> editorial.

S2: the same prompt, with the chosen S1 still as the first reference.

### V1 / V2 — reveal clip

> Slow, smooth aerial dolly over a tilt-shift miniature of Lower Manhattan, starting from
> the supplied frame. The camera glides gently forward and slightly down toward the
> central cluster of towers over five seconds, then settles to a steady final
> composition. Light moves subtly across the glass; water ripples faintly; tiny cars drift
> along the streets. Shallow tilt-shift depth of field throughout. No cuts, no camera
> shake, no zoom pulses. No text, logos or interface. The buildings keep their shape and
> position the whole time.

### S3 — variants of the master (edit S2, keep geometry)

- **Bull:** "Same image, same buildings and framing. Warm early-morning sunlight from the
  left, long soft shadows, a light golden haze. A few more towers carry a restrained
  emerald-green glow in their glass. Nothing else changes."
- **Bear:** "Same image, same buildings and framing. Cool overcast light, charcoal-grey
  sky reflected in the water, flatter shadows. A few towers carry a restrained deep-red
  tint in their glass. No damage, no storm, no fire. Nothing else changes."
- **Night:** "Same image, same buildings and framing, at dusk after the close. Deep blue
  sky, warm lit windows scattered across the towers, streetlights along the waterfront,
  soft reflections in the water. Calm, not neon. Nothing else changes."
- **Blueprint:** "Same composition rendered as a precise architectural blueprint: thin
  white linework of every building and street on deep navy, a subtle grid, no text or
  annotations."

## Rough cost

Exact per-call prices show up in the first generation result. The test round is S1 (4
stills), two or three V1 drafts and S2, which should stay well inside 150 credits even if
the "unlim" models do charge. V2 and S3 come after you have picked a direction.

## After generation

1. Download originals, record the model, prompt, settings and seed of each kept output,
   and keep masters outside the repos.
2. Make web derivatives: an MP4 (H.264) plus a WebM of about 1–3 MB, and a JPG/WebP
   poster taken from the last frame.
3. Add a Market City entry to `klystrn.github.io/src/data/projects.json` (needs your
   project data) and the hover/focus `CinematicMedia` component, and make `/` show
   Paper mode. That repo needs push access first.
