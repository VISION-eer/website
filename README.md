# Video to Space — project site

Editorial site for the video-to-3D reconstruction project: a phone walkthrough in, a measured,
gravity-aligned 3D room out. Static, Astro 5, no tracking, no cookies, no backend.

## Run it

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # -> dist/
npm run preview
npm run check      # astro check (type + template diagnostics)
```

`npm install` may report blocked install scripts on npm 11. Astro needs two of them:

```bash
npm install-scripts approve esbuild
npm install-scripts approve sharp
```

## Structure

```
public/data/        real pipeline output, committed (see "Assets")
src/data/site.ts    EVERY factual claim and number on the site, with its source
src/styles/         tokens.css (the only place raw colour/size/duration values live) + base.css
src/components/     Nav, Hero, Viewer, FilmStrip, PipelineRow, Footer, ArrowLink, CircleArrow, Pill
src/scripts/        viewer.ts — the three.js point-cloud and mesh viewer
src/pages/          index (long-form landing), outputs, roadmap (the drone), about, 404
scripts/            prepare-assets.mjs — turns a pipeline run into web assets
```

Five routes. The landing page carries the story end to end; `/outputs`, `/roadmap` and `/about`
go deeper. Everything is reachable from the home page or the footer in at most two clicks.

`/outputs` is generated from the real planner and exporter in `roomscan-recon`:

- the **capability matrix** (3 capture tiers × 6 outputs) mirrors the rules in `router/recipes.py`
  — gravity and metric scale need device poses, sensor depth needs tier A, splat needs CUDA
- the **recipes** are `router/recipes.py::_recipe_name()`
- the **file formats** are what `export/cli.py` actually writes, with the real details
  (DXF R2010 layers, USDA +Z up, LAZ 1 mm / 16-bit colour)

If those modules change, update `src/data/site.ts` — it is the only place these live.

## Assets

`public/data/` is generated from a real `roomscan-recon` run and **committed**, so the site builds
on any machine without the pipeline present. To regenerate from a different run:

```bash
node scripts/prepare-assets.mjs --src <path to stage_a>
```

It produces:

| File | What | Size |
|---|---|---|
| `data/cloud.bin` | fused point cloud, decimated 167,404 -> 89,674 points | 1.28 MB |
| `data/mesh.glb` | the textured OpenMVS mesh, copied unchanged | 1.9 MB |
| `data/frames/*.jpg` | the 24 input frames, 320px, greyscale | 415 KB |

`cloud.bin` is a small custom binary (magic `V23C`, version 2) — a 52-byte header with the point
count, bounding box and centroid, then `float32` positions and `uint8` colours. The format is
documented at the top of `scripts/prepare-assets.mjs`. The **centroid matters**: points are
written centroid-relative while `mesh.glb` keeps the pipeline's original coordinates, so the
viewer needs the centroid to line the two up.

## Rules this site follows

1. **Every number traces to a run.** `src/data/site.ts` is the single source of truth and names
   the file each figure came from. Nothing is estimated or rounded to look better.
2. **Failures stay visible.** The "What does not work yet" section is not optional.
3. **The demo scan is synthetic** and the page says so, in the caption, next to the viewer.
4. **No claims of a first.** Any novelty claim is narrow, specific, and survives a prior-art
   search, or it is not written.
5. **Tokens only.** No raw hex, px radius or duration outside `src/styles/tokens.css`.
6. **It works without JavaScript.** Content is in the HTML; the scroll reveal only engages once
   JS has confirmed it can drive it, and a failsafe undoes it if the module never runs. The
   mobile menu is a checkbox, not a drawer.

## Accessibility

Lighthouse on `/`, `/roadmap` and `/about`: accessibility 100, best practices 100, SEO 100.

Note that `--text-dim` and `--text-mute` are **darker than the palette swatches on purpose**.
`#8A8985` on `#F8F7F5` is 3.27:1 and `#A8A6A1` is 2.27:1 — both below the WCAG AA 4.5:1 floor for
body text. The two text greys keep the quiet, secondary feel and pass. The lighter swatches
remain available for hairlines and fills, never for text.

## Performance

three.js (187 KB gzipped) is a lazy chunk: the hero loads it on idle, the main viewer only when it
scrolls within 300 px of the viewport. The mesh GLB downloads only if someone selects Mesh or
Textured. Rendering pauses whenever a canvas leaves the viewport.

## Before publishing

- [ ] Set the real domain in `astro.config.mjs` (`site`) and uncomment the sitemap in `robots.txt`
- [ ] Add a contact route on `/about` — no personal address is printed anywhere by default
- [ ] Decide hosting. The related code repositories are private; Cloudflare Pages is free with
      private repos, GitHub Pages from a private repo is believed to need a paid plan
- [ ] Re-check the drone page's regulatory paragraph against the correct jurisdiction

## Licence

MIT.
