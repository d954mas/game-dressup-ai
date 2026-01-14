# 🛠 Marshmallow Dress Up — Technical Specification (MVP)

## Platform & Stack

- Platform: Poki (Web iframe)
- Stack: HTML, CSS, JavaScript
- Rendering: Canvas 2D
- UI: DOM over Canvas
- No engines
- No external libraries

---

## Orientation & Layout

- Portrait: primary
- Landscape: supported
- Responsive UI and scene
- Safe-area aware (mobile)

---

## Canvas & Rendering

- Design space: 768×768
- DPI-aware rendering
- Canvas scales to container
- Character rendered via layered sprites

---

## Layers & Render Order

Z-index based rendering:

- Background: 0
- Body: 100
- Bottom: 200
- Top: 300
- Face: 400
- Accessories: 500–599

---

## Character Origin & Pivot

- Fixed character origin in design space
- Each item defines a pivot point
- Optional body-specific offsets for clothing

---

## Customization Categories

- Background
- Body
- Face
- Top
- Bottom
- Accessories

Slots:
- One item per category
- Accessories toggle on/off

---

## Inventory Interaction Rules

### Background / Body / Face / Top / Bottom
- Explicit `None` item exists
- Clicking `None` unequips
- Clicking equipped item does nothing

### Accessories
- No `None` item
- Clicking equipped item toggles off

---

## Data

- Items defined in JSON
- Fields: id, category, icon, layer, pivot, z, tags, unlock

---

## Themes & Likes

- Theme chosen on start
- Likes always awarded
- Bonus for tag matches
- No penalties

---

## Save System

- localStorage
- Saves:
  - likes
  - unlocked items
  - equipped items

---

## Rewarded Ads

- Stubbed API
- Promise-based interface
- Always success in MVP

---

## MVP Completion Criteria

- Responsive portrait & landscape
- Correct layering & pivots
- Functional likes & unlocks
- Stable in Poki iframe

---

**End of document**
