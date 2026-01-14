# AGENTS.md

## Project Overview
Marshmallow Dress Up — уютная 2D игра-передевалка для веба (Poki iframe).
Игрок кастомизирует "маршмеллоу" персонажа: фон, тело, лицо, одежду и аксессуары.

## Goals (MVP)
- Корректная отрисовка слоев и pivot-центров.
- Работает в портретной и ландшафтной ориентациях.
- Система лайков и анлоков.
- Стабильно в iframe Poki.

## Tech Stack
- HTML, CSS, JavaScript (без фреймворков и библиотек).
- Canvas 2D для рендера персонажа.
- DOM UI поверх Canvas.
- Данные предметов в JSON.

## Rendering & Layout Rules
- Design space: 768x768.
- DPI-aware canvas scaling.
- Safe-area aware (mobile).
- Portrait primary, landscape supported.

## Layering (Render Order)
- Background: 0
- Body: 100
- Bottom: 200
- Top: 300
- Face: 400
- Accessories: 500–599

## Customization Rules
- Категории: Background, Body, Face, Top, Bottom, Accessories.
- По одному предмету на категорию.
- Background/Body/Face/Top/Bottom: есть пункт "None" для снятия.
- Accessories: "None" нет, клик по выбранному аксессуару выключает.

## Data Format (Items)
JSON-поля предмета: `id`, `category`, `icon`, `layer`, `pivot`, `z`, `tags`, `unlock`.

## Save System
- localStorage: likes, unlocked items, equipped items.

## Ads (MVP)
- Stubbed API.
- Promise-based interface.
- Всегда успешный результат.

## UI/UX Note
- По возможности избегаем текста в интерфейсе: дети не читают, основной смысл передаем иконками/визуалом.
