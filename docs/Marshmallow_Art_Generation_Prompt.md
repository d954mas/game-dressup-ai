# 🎨 Marshmallow Dress Up — Art & Image Generation Prompt

## Global Art Style

- 2D illustration
- creepy-cute, child-friendly
- jutik-style creature (doll/monster vibe)
- soft rounded shapes with slight asymmetry
- thick smooth outlines
- flat colors, muted pastels with bold accents
- minimal soft shading allowed
- stitched/patchwork details, mismatched features, quirky teeth/eyes
- no gradients
- no textures or noise
- no realism
- no gore, no horror realism
- no lighting effects
- no shadows

Target audience: kids 8-14 (gender-neutral)

---

## Canvas & File Requirements

- Canvas size: 768×768 px
- Background: transparent
- Format: PNG
- RGB color space
- No text
- No watermark
- No cropping

---

## Layer-Based Asset System

Each file belongs to exactly one layer:

- BACKGROUND
- BODY
- FACE
- TOP
- BOTTOM
- ACCESSORY

Only draw what belongs to that layer.

---

## Alignment Rules

- Items centered horizontally
- Vertical placement slightly below center
- Designed to fit the base jutik body
- Consistent positioning across items

---

## Variant Grid Requirement

Generate **9 variants in a single image**, arranged in a 3×3 grid:

```
[1][2][3]
[4][5][6]
[7][8][9]
```

- Equal spacing
- No overlap
- Transparent background

---

## Variant Modes

### Mode A — Same item, visual variations
- Color
- Size
- Small decorations

### Mode B — Same category, different items
- Different designs
- Same layer

---

## Restrictions

- No background elements (unless BACKGROUND layer)
- No body parts outside BODY layer
- No faces outside FACE layer
- No clothes outside TOP/BOTTOM
- No accessories mixed with clothing
- No shadows
- No text
- No gore, blood, or scary realism

---

## Output Expectations

- Clear silhouettes
- Consistent proportions
- Easy to split into individual PNG files
- Ready for dress-up layering

---

**End of document**
