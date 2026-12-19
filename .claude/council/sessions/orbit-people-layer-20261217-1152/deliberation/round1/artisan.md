## Artisan Position — Orbit-style people layer in Cohive

**Core recommendation:** Build the people layer from Cohive's existing parts: hexagons, glass `panelCard`, capsule controls, `cvrise`/`cvslide`/`cvpop`, `var(--ease-out|spring)`. Do not import Orbit's look. Add five small composites (`hexAv`, `orbitRing`, `nudgeCard`, `srcChip`, `cvSwitch`) and one shared `<Sheet>`. Do not add a sixth tab. People goes into the Hive tab, and the directory opens as a full sheet.

**Key argument:**
Orbit's "calm orbit of people" fits a shape Cohive already has. The hive is the membership unit (CLAUDE.md), and its mark is a hexagon. So people become hex avatars arranged around the hive hex. That is Orbit's idea drawn in Cohive's own grammar, with no new brand surface. Every value must come from a token. Today `--honey` resolves to azure `#4eb4ff`, but the design reference and CLAUDE.md say honey amber `#F5A524`. That conflict is unresolved, so a hard-coded colour in any new surface would be wrong under one of the two outcomes. Tokens follow whichever side wins. Hierarchy per surface: one loud element, which is either the search capsule or the single primary action, and everything else in `--soft`. Motion only explains where things come from: sheets rise, nudges leave, a sent intro confirms. Nothing loops for decoration.

**Risks if ignored:**
- **Hierarchy collapse.** Five new surfaces each with a `--grad` CTA would drown the Hive tab. Allow one gradient element per viewport. Secondary actions use `ghostBtn`.
- **Contrast failures that axe misses.** Maya `#A78BFA` is 2.48:1 on light `--bg` and Ben `#34D399` is 1.75:1, so member colours must never be text or initials in light mode. In light mode, `--onGrad #f4f9ff` on the `#4eb4ff` end of `--grad` is 2.13:1. This already happens in `ctaBtn`. axe can't read gradients, so it reports clean.
- **Reduced-motion bug.** The global reduce rule zeroes duration but not `animation-delay`. The first staggered entrance (`--i` delay) with `both` fill would leave avatars invisible during their delay.
- **Design debt.** The `PricingSheet` focus-trap/backdrop code would be copied three times (profile, share, directory) unless `<Sheet>` is extracted first.

**Dependencies on other domains:**
- Advocate/Pathfinder: confirm "People" lives in Hive plus a sheet rather than a tab, and the order of the For-you section.
- Architect: the person model needs `color`, `sources[]`, a `lastChanged` flag and a share-scope shape. The visuals bind to those.
- Owner decision: azure vs honey `--honey`. Not mine to settle. My specs are colour-agnostic.

---

### Appendix A — Visual audit notes (existing surfaces, people-relevant)

**Squint test:** On Hive, the loud element is the map overlay and then the hive cards (accent rail plus hex). Activity rows are quiet, which is correct. In CrewView, member pills, the input and the "Copy hive invite link" capsule have equal weight, so the reading order is unclear.

| Finding | Fix |
|---|---|
| [IMPROVEMENT] Avatars are three different things: `memberDot` (9px), stacked 20px circles (HomeTab) and a 52px gradient circle with initial (YouTab). | Use one `hexAv` composite at sizes 20/32/44/72. Circles stay only for "You". |
| [IMPROVEMENT] CrewView's `+` button is unclassed inline styles and doesn't use `press`. | Use `ghostBtn press tapTarget`. |
| [CRITICAL] The YouTab switch animates `left` (layout), and `background .25s ease` is off-system. | Use the `cvSwitch` composite with a `transform` thumb and `var(--ease-spring)`. |
| [IMPROVEMENT] Hard-coded `rgba(78,180,255,…)` appears in `ghostBtn`, `gw-btn--contact` and the focus ring. | New composites use `color-mix(in srgb, var(--honey) 8%, transparent)`, so a palette swap is one token. |
| [CRITICAL] `onGrad` on the light gradient start is 2.13:1 (pre-existing). | Don't fix it in this PR. New small labels sit on solid `--honey` (light 6.18:1 on `--bg`) or `--panelS`, never on `--grad`. |

**Contrast report (computed):**

| Pair | Ratio | AA |
|---|---|---|
| `--soft` on `--bg` dark / light | 6.84 / 6.80 | Pass |
| `--honey` on `--panelS` dark / light | 7.67 / 6.54 | Pass |
| `#041018` initial on Maya/Ben/You fill | 7.06 / 10.0 / 8.51 | Pass |
| Mint/violet as text on light `--bg` | 1.75 / 2.48 | **Fail**: never as text |
| Mint "new" ring on light (UI, needs 3:1) | 1.75 | **Fail**: use `--honey` ring |

**Quick wins:** (1) Hex avatars with navy initials everywhere. (2) Extract `<Sheet>`. (3) Add the `cvSwitch` composite.

### Appendix B — Motion spec

All motion uses the existing curves. No new easing.

| Token | Value |
|---|---|
| micro | 160ms `--ease-out` (press, chip toggle) |
| short | 240ms `--ease-out` (fade, exit) |
| medium | 400ms `cubic-bezier(.2,.9,.25,1.1)` (= existing `cvrise`) |
| sheet | 480ms `--ease-spring` (= existing `cvslide`) |
| stagger | 40ms × index, cap 8, rest appear with item 8 |

| Interaction | Full motion | Reduced |
|---|---|---|
| People section enter | `.rv` Reveal (existing) | instant (existing) |
| Orbit ring enter | avatars `cvpop` 360ms, delay `calc(var(--i)*40ms)`; ring stroke `cvfade` 240ms | instant, delay 0 |
| Orbit idle | **none**. No rotation. Atmosphere already supplies ambient life | — |
| Profile / share / directory sheet | backdrop `cvfade` 240ms; sheet `cvslide` 480ms spring; close = reverse 240ms ease-in | crossfade only |
| Search results | list `cvfade` 160ms on query settle; no per-row stagger (search must feel instant) | instant |
| Nudge dismiss / done | `opacity→0, translateX(24px) scale(.98)` 240ms ease-in, then unmount; siblings reflow instantly | instant remove |
| Intro / invite sent | capsule label crossfades to "Sent", hex check `cvpop` 320ms, then existing Toast | label swap only |
| Share toggle | thumb `translateX(20px)` 240ms `--ease-spring`; track background 240ms | instant |

Use only composite-only properties (transform, opacity). Required CSS addition inside the existing reduce block:
```css
.cv *, .cv *::before, .cv *::after { animation-delay: 0s !important; transition-delay: 0s !important; }
```

### Appendix C — Composite proposals (`globals.css`, "Repeated composites")

```css
/* Hex avatar: member colour fill, navy initial (≥7:1 on every seed colour). */
.hexAv { --s: 32px; width: var(--s); height: var(--s); flex-shrink: 0;
  clip-path: polygon(50% 0%,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%);
  display: grid; place-items: center; background: var(--c, var(--honey));
  color: #041018; font: 700 calc(var(--s) * .4)/1 'Space Grotesk', system-ui, sans-serif; }
/* "Something changed" ring: clip-path eats borders, so wrap in a 2px honey hex (≥3:1 both themes). */
.hexAvRing { padding: 2px; display: inline-grid; background: var(--honey);
  clip-path: polygon(50% 0%,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%); }

/* Orbit ring: people around the hive hex. Max 8 + "+N". */
.orbitRing { position: relative; aspect-ratio: 1; width: min(100%, 280px); margin: 0 auto;
  container-type: inline-size; }
.orbitRing::before { content: ''; position: absolute; inset: 14%; border-radius: 50%;
  border: 1px dashed var(--lineB); animation: cvfade .24s var(--ease-out) both; }
.orbitRing__node { position: absolute; left: 50%; top: 50%;
  transform: rotate(var(--a)) translateY(-40cqw) rotate(calc(-1 * var(--a))) translate(-50%, -50%);
  animation: cvpop .36s var(--ease-spring) both; animation-delay: calc(var(--i, 0) * 40ms); }
/* Each node is a <button class="press tapTarget">, so it stays 44px even when hexAv is 32px. */

/* "For you" nudge: panelCard + accent rail (same as hive cards). */
.nudgeCard { composes: panelCard; /* apply both classes in TSX */ display: flex; gap: 12px;
  align-items: center; padding: 14px 16px; border-radius: var(--r-panel); position: relative; overflow: hidden; }
.nudgeCard::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 4px;
  border-radius: 0 999px 999px 0; background: var(--c, var(--honey)); }
.nudgeCard.is-leaving { opacity: 0; transform: translateX(24px) scale(.98);
  transition: opacity .24s cubic-bezier(.4,0,1,1), transform .24s cubic-bezier(.4,0,1,1); }

/* Fact source chip ("via Contacts · 2d"). */
.srcChip { display: inline-flex; align-items: center; gap: 5px; font: 600 10px/1 'Space Grotesk', sans-serif;
  letter-spacing: .08em; text-transform: uppercase; color: var(--soft);
  border: 1px solid var(--line); border-radius: 999px; padding: 4px 8px; }

/* Plain-language search capsule: inherits .cv input; adds leading hex glyph. */
.askBar { position: relative; } .askBar input { padding-left: 44px; }
.askBar::before { content: ''; position: absolute; left: 18px; top: 50%; width: 12px; height: 12px;
  margin-top: -6px; background: var(--honey);
  clip-path: polygon(50% 0%,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%); }
.askBar mark { background: color-mix(in srgb, var(--honey) 18%, transparent); color: var(--ink); border-radius: 4px; }

/* Switch: replaces YouTab's inline one; used for share scopes. */
.cvSwitch { width: 52px; height: 32px; border-radius: 999px; border: 1px solid var(--lineB);
  background: var(--bg2); position: relative; padding: 0; transition: background .24s var(--ease-out); }
.cvSwitch[aria-checked='true'] { background: var(--honey); }
.cvSwitch::after { content: ''; position: absolute; top: 5px; left: 5px; width: 20px; height: 20px;
  border-radius: 999px; background: #fff; transition: transform .24s var(--ease-spring); }
.cvSwitch[aria-checked='true']::after { transform: translateX(20px); }

/* Sheet shell: extracted from PricingSheet. */
.cvSheet { position: relative; border: 1px solid var(--lineB); border-radius: 36px 36px 0 0;
  max-height: 88%; overflow-y: auto; overscroll-behavior: contain; outline: none;
  padding: 14px 20px calc(var(--safe-bottom, 16px) + 28px);
  background: linear-gradient(180deg, var(--bg2), var(--bg));
  animation: cvslide .48s var(--ease-spring) both; }
```
(Drop the `composes:` line, since this is plain CSS. Apply `panelCard nudgeCard` together.)

**Profile sheet layout:** 72px `hexAv` → name (grot 23/700, -.02em) → one `--soft` line (e.g. "Ben · in your Lisbon hive") → fact rows as `.listRow`, each with a `srcChip` on the right → action capsules: one primary (`ctaBtn`, "Intro" or "Invite"), the rest `ghostBtn` → "What Maya sees" `cvSwitch` rows.

**If a tab is added anyway** (not my recommendation): it needs a glyph the current five shapes don't use. An orbit ring works, `path(evenodd, 'M7.5 0a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15zM7.5 3.5a4 4 0 1 1 0 8a4 4 0 1 1 0-8z')` (15px box), with fallback `polygon(50% 0%,100% 38%,81% 100%,19% 100%,0% 38%)` (pentagon). Six tabs at 390pt are about 59pt each, which still clears 44pt. HIG caps tab bars at five.
