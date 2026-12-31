# Design System -- Battery Teardown Intelligence Platform

## 1. Visual Identity & Personality

- **Brand personality:** Confident, approachable, energetic, industrial, and intelligent -- inspired by Wise's bold, optimistic light design language rather than generic dark SaaS templates.
- **Core tenet:** High-contrast colour blocks and expressive display typography create unmistakable presence on overview and brand surfaces, while operational screens (procedures, teardown sessions, incidents, catalogue) stay bright, calm, and effortless to read.

## 2. Colour System

All values are defined as CSS custom properties in `apps/web/src/styles/tokens.css`.

| Token                  | Hex       | Role                                                                                  |
| ---------------------- | --------- | ------------------------------------------------------------------------------------- |
| `--color-bright-green` | `#9FE870` | Primary brand accent, active navigation pills, primary pill buttons, highlight blocks |
| `--color-forest-green` | `#163300` | Brand header, display typography, dark colour blocks, high-contrast ink on green/aqua |
| `--color-aqua`         | `#A0E1E1` | Secondary calm accent blocks, status pills, selective operational highlights          |
| `--color-white`        | `#FFFFFF` | Clean operational card surfaces and inverse text on forest green                      |
| `--color-off-white`    | `#F7F8F5` | Primary page canvas                                                                   |
| `--color-charcoal`     | `#21231D` | Primary dark headings and strong values on light surfaces                             |
| `--color-body`         | `#454745` | Readable body copy and descriptions                                                   |

### Contrast Guarantees (WCAG AA+)

- `#163300` on `#9FE870` (~9.8:1) and `#A0E1E1` (~9.8:1) -- AAA.
- `#FFFFFF` on `#163300` (~13.8:1) -- AAA.
- `#21231D` on `#FFFFFF` (~15.5:1) and `#F7F8F5` (~14.6:1) -- AAA.
- `#454745` on `#FFFFFF` (~9.2:1) and `#F7F8F5` (~8.7:1) -- AAA.

## 3. Typography

- **Display headings:** `Archivo Black` (`h1`, hero headlines, expressive section headings, feature block titles).
- **Body & interface controls:** `Inter` (`400` body, `500`–`600` navigation/labels, `700` buttons and emphasis).
- **Discipline:** Sentence-case UI labels throughout. Avoid excessive uppercase micro-labels and tiny monospace text.

## 4. Brand Mark

- Original `3 × 3` chequered geometric **B** mark (`apps/web/src/components/BrandLogo.tsx`, `apps/web/public/logo.svg`) built from solid squares and quarter circles meeting at corner points.
- Rendered inside a `#9FE870` rounded badge with `#163300` fill in the forest-green application header.

## 5. Layout, Surfaces & Components

- **Brand header:** Sticky `#163300` forest-green header with rounded pill links; active route (`aria-current="page"`) highlights in `#9FE870` with `#163300` ink.
- **Mobile navigation:** Native `<dialog>` drawer (`showModal()`) with crisp light `#F7F8F5` canvas, forest-green header, Escape/backdrop/Close dismissal, and focus restoration.
- **Colour-block cards:** Generously rounded (`24px`–`32px` radius) with asymmetric 12-column compositions on Overview and clean `#FFFFFF` cards on operational routes.
- **Pill controls:** Full-radius (`9999px`) buttons, badges, and icon circles.
- **Honest empty states:** No invented statistics, customer data, or AI visual clichés.

## 6. Accessibility & Motion

- Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<dialog>`), skip link to `<h1 id="main-content" tabIndex={-1}>`, and explicit accessible names on all icon-only controls.
- High-contrast `3px` `:focus-visible` outlines (`#163300` on light surfaces, `#9FE870` on forest-green surfaces).
- Full `@media (prefers-reduced-motion: reduce)` support.
