# SAYDEX PROTOCOL — DESIGN SYSTEM SPECIFICATION

## 1. Brand Philosophy
Saydex Protocol is an institutional-grade, decentralized exchange and concentrated liquidity routing terminal. The interface is engineered on the principle: **"Complex protocol underneath, effortless interface above."** 

### Core Attributes
- **Precision:** Clean geometric alignments, strict typographic hierarchies, zero decorative clutter.
- **Calm & Confident:** Restrained visual accents, subtle lighting, no aggressive neon or gratuitous animations.
- **Financial Rigor:** High-legibility numeric formatting, explicit risk disclosures, transparent execution routing, deterministic states.

---

## 2. Semantic Color Architecture

Tokens live in `src/index.css`. Text and status colours meet WCAG AA (4.5:1) on every surface in both themes.
Use `--on-primary` for text on a primary fill, and keep text at 11px or larger.

| Token | Dark | Light |
|---|---|---|
| `--bg-app` | `#020706` | `#F8FBFA` |
| `--bg-subtle` | `#04100D` | `#EEF5F3` |
| `--bg-surface` | `#061512` | `#FFFFFF` |
| `--bg-surface-elevated` | `#0C1F1B` | `#FFFFFF` |
| `--bg-surface-hover` | `#102B25` | `#F1F8F6` |
| `--bg-surface-active` | `#16382F` | `#E6F1EE` |
| `--bg-input` | `#04100D` | `#EEF5F3` |
| `--text-primary` | `#F0F7F5` | `#0F172A` |
| `--text-secondary` | `#9DB1AC` | `#475569` |
| `--text-tertiary` | `#8CA19B` | `#5B6B82` |
| `--text-disabled` | `#566964` | `#94A3B8` |
| `--border-app` | `#11302A` | `#DAE7E3` |
| `--border-subtle` | `#0B221D` | `#E9F1EF` |
| `--border-strong` | `#1C4A41` | `#BFD4CE` |
| `--primary` | `#00D2B4` | `#00786A` |
| `--primary-hover` | `#00E8C7` | `#006659` |
| `--primary-active` | `#00BFA3` | `#00554B` |
| `--on-primary` | `#020706` | `#FFFFFF` |
| `--primary-subtle` | `rgba(0, 210, 180, 0.12)` | `rgba(0, 120, 106, 0.08)` |
| `--primary-glow` | `rgba(0, 210, 180, 0.25)` | `rgba(0, 158, 135, 0.18)` |
| `--success` | `#10B981` | `#047857` |
| `--success-subtle` | `rgba(16, 185, 129, 0.12)` | `rgba(5, 150, 105, 0.10)` |
| `--warning` | `#F59E0B` | `#A84B08` |
| `--warning-subtle` | `rgba(245, 158, 11, 0.12)` | `rgba(217, 119, 6, 0.10)` |
| `--error` | `#FB5E78` | `#BE123C` |
| `--error-subtle` | `rgba(244, 63, 94, 0.12)` | `rgba(225, 29, 72, 0.10)` |
| `--info` | `#38BDF8` | `#0369A1` |
| `--info-subtle` | `rgba(56, 189, 248, 0.12)` | `rgba(2, 132, 199, 0.10)` |

---

## 3. Typography Matrix

| Role | Font Family | Size | Weight | Tracking | Purpose |
|---|---|---|---|---|---|
| **Display** | Inter | 2.5rem (40px) | Bold (700) | -0.025em | Landing hero headline |
| **Heading 1** | Inter | 2.0rem (32px) | Bold (700) | -0.02em | Section titles, major metrics |
| **Heading 2** | Inter | 1.5rem (24px) | SemiBold (600) | -0.015em | Card headers, modal titles |
| **Heading 3** | Inter | 1.25rem (20px) | SemiBold (600) | -0.01em | Sub-headers, table categories |
| **Body Large** | Inter | 1.125rem (18px) | Regular (400) | 0 | Lead paragraphs, input values |
| **Body** | Inter | 1.0rem (16px) | Regular (400) | 0 | Standard UI text, labels |
| **Body Small** | Inter | 0.875rem (14px) | Regular/500 | 0 | Secondary metrics, descriptions |
| **Caption** | Inter | 0.75rem (12px) | Medium (500) | +0.02em | Helper text, fee tiers |
| **Numeric Mono** | JetBrains Mono | Variable | Medium (500/600) | 0 | Wallet addresses, tx hashes, calldata |

---

## 4. Spacing, Radius & Elevation

### Spacing Scale (Rem / Px)
- `2xs: 4px` · `xs: 8px` · `sm: 12px` · `md: 16px` · `lg: 24px` · `xl: 32px` · `2xl: 48px` · `3xl: 64px`

### Border Radius Scale
- **XS (`6px`):** Small badges, pills, tooltips
- **SM (`8px`):** Dropdown items, input secondary tags, mini buttons
- **MD (`12px`):** Standard buttons, text inputs, token selector rows
- **LG (`16px`):** Main swap card, position cards, pool summaries
- **XL (`24px`):** Modal dialogs, hero banners, high-elevation containers

### Elevation & Shadows
- **Flat:** `border: 1px solid var(--border-app)`
- **Elevated:** `0 4px 20px -2px rgba(0, 0, 0, 0.35), 0 0 0 1px var(--border-app)`
- **Accent Glow:** `0 0 24px -4px rgba(0, 210, 180, 0.22)`

---

## 5. Motion Guidelines
- **Micro-interactions (Hover, press, toggle):** `120ms - 180ms ease-out`
- **Modals & Expanders:** `220ms - 300ms cubic-bezier(0.16, 1, 0.3, 1)`
- **Ambient hero canvas:** pauses off-screen, in a hidden tab, and under reduced motion
- **Accessibility:** Fully supports `prefers-reduced-motion: reduce`

---

## 6. Key Components & Anatomies

1. **Swap Terminal:** Dual input container with balance auto-fill (25%, 50%, MAX), inverted flip trigger with 180° rotation, real-time rate calculator, MEV slippage controls, and route breakdown.
2. **Token Selector:** Instant search, verified protocol badges, risk audit flags (unverified contract, freeze authority, honeypot tax), token balances and USD values.
3. **Concentrated Liquidity Visualizer:** Interactive range boundaries with live fee estimation and in-range APR calculations.
4. **Market Explorer:** High-density data tables with responsive column collapsing, chain filtering, and volume charts.
5. **Wallet Connect Modal & State:** EVM wallet connection and account state.

## Home page

**Logo:** use `BrandLogo` (crystal and name), `BrandMark` or `BrandHero` from `src/components/common/BrandLogo.tsx`. It is always transparent: no box, tile or version badge around it.

The whole site shares the home page's look: Bricolage Grotesque headings and buttons, a two-tone page title (`PageHeader`: `Explore /tokens`), pill buttons and tabs, near-black green surfaces, panels lit from the top edge (`.glow-card`), the string field behind the page top, and sections that rise in (`.page-rise`). There is one accent: older blue, indigo, purple and cyan classes resolve to `--primary`; network, token and wallet logos keep their own colours. Every animation stops under `prefers-reduced-motion`. All figures come from the token list, the chain list or live prices; do not add invented user counts, ratings or awards.
