# Sprout.txt

Type a sentence and watch it grow, stage by stage, into a rotating 3D island made of letters.

**Live:** https://naenalie.github.io/ascii-sprout/ (the site itself is in Bahasa Indonesia)

![A floating ASCII island with a tree, grown from a sentence](docs/screenshot.png)

The same sentence always grows the same garden, so a link like
`https://naenalie.github.io/ascii-sprout/#hujan pagi di jendela kamar` is a garden you can send to someone.

## What it does

- **Reads your sentence** (Indonesian or English). Words like *hujan* (rain), *malam* (night), *laut* (sea), *sedih* (sad) or *bunga* (flower) change the sky, the weather, the shape of the tree, the flowers and who visits. The page lists every word it used and what it changed.
- **Grows it in nine stages**: sky, rock, ground, trunk, leaves, blooms, fruit, visitors, name. Each stage has a caption, and you can jump to any of them.
- **Draws it as ASCII in 3D**: about 30,000 points, lit by a lamp, turning slowly. Drag to turn it yourself.
- **Lets you keep it**: save a PNG, copy the frame as plain text, record the whole growth as a video, or copy a link.

## How it works

1. **Seed.** The sentence is normalised and hashed (FNV-1a) into a 32-bit seed for a small PRNG (mulberry32). Everything after this is deterministic.
2. **Reading.** A hand-written lexicon of Indonesian and English stems maps words to traits: time of day, weather, mood, droop, branch angle, flowers, fruit, waterfall, visitors. The longest matching stem wins, so *sunyi* (quiet) is not read as *sun*. No model and no server are involved.
3. **Tree.** A stochastic 3D L-system. The bud `X` is rewritten 5 or 6 times with one of three rule sets (`whorl`, `leader`, `bush`), for example `X → F[&X]/[&X]/[&X]`. A turtle then walks the string in 3D: `F` moves forward, `+ -` yaw, `& ^` pitch, `/ \` roll by the golden angle, `[ ]` push and pop. After each step the heading bends toward the light, or toward the ground for sad words, and sideways for wind.
4. **Island and the rest.** The rock is a layered cone sampled as a surface with normals; soil, grass, leaves (a fuzzy ball on every bud), flowers and fruit are sampled point clouds. Birds, butterflies, fireflies, rain and the waterfall move every frame.
5. **Rendering.** Each frame the points are rotated, tilted and projected with perspective into a grid of character cells. A z-buffer keeps the nearest point per cell, back faces are culled, a fixed lamp gives each point a brightness, and the brightness picks a glyph from that material's ramp (stone is `.:-=+*#%@`). Newborn points flash `*` then `+`. Cells are painted to a canvas grouped by colour, about 30 frames per second.

This fits a computer graphics course (3D transforms, perspective projection, z-buffering, shading) and a formal languages course (L-systems are rewriting grammars).

## Run it locally

It is plain HTML, CSS and JavaScript modules with no build step.

```sh
npx serve .        # or any static server
npm test           # node's built-in test runner
```

## Files

- `js/reader.js` sentence to genome
- `js/grow.js` genome to a staged 3D point cloud, including the L-system
- `js/render.js` projection, z-buffer, lighting and glyph choice
- `js/app.js` page, timeline and exports
- `test/` determinism, reader, stages and frame time

## Credits

Inspired by ASCII growth animations on TikTok. Colour palette from a market-stall photo: blue crate `#293379`, tomato `#b81817`, citrus `#e5a300`, lettuce `#a6af32`, green beans `#607829`, orange `#ee7302`.

MIT licence.
