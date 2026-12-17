## Artisan Final Position — Orbit people layer

**Revised recommendation:** People lives in Hive. A Plans · People segmented switch uses the existing `chipStyle`. A For you stack (up to 3) is hidden when empty. Every name opens one Person sheet. Existing composites plus five new ones, tokens only.

**Concessions made:**
- The orbit ring becomes V2 polish. People ships as a `hexAv` list in `listRow`.
- Share-scope toggles are dropped (nothing enforces them yet); `cvSwitch` is optional.
- No sixth tab, so no tab glyph.

**Non-negotiables:**
- Member colour is never text. Initials are `#041018` on the member fill (7:1 or better).
- New small labels never sit on `--grad`.
- One gradient CTA per viewport. "Plan with X" is primary; everything else uses `ghostBtn`.
- Indicator rings use `--honey` (3:1 in both themes).
- Motion uses transform and opacity only, plus the reduced-motion delay fix.
- No raw hex or `rgba(78,180,255,…)` in new code.

**Implementation notes — add to `globals.css` composites:**
- `.hexAv`: hex clip, `--s` size (20/32/44/72), `--c` fill, navy grot initial.
- `.hexAvRing`: 2px `--honey` hex wrapper for "changed recently".
- `.nudgeCard` (with `panelCard`): 4px `--c` rail. `.is-leaving` animates opacity 0 and `translateX(24px) scale(.98)` over 240ms `cubic-bezier(.4,0,1,1)`, then unmounts.
- `.srcChip`: 10px uppercase `--soft` capsule for "From your hive" / "Only on this phone".
- `.askBar`: input with a 12px `--honey` hex glyph and `mark` at `color-mix(--honey 18%)`.
- `.cvSheet`: extracted from `PricingSheet` (`cvslide .48s var(--ease-spring)`), shared by the Person sheet, contact import and the card preview. A `<Sheet>` component owns the focus trap.
- Stagger: `animation-delay: calc(var(--i) * 40ms)`, capped at `--i` = 8. Search results don't stagger; they use `cvfade .16s`.
- A sent intro or invite swaps the label and runs `cvpop .32s` on a hex check, followed by the existing Toast.

**Reduced-motion fix** (inside the existing `@media (prefers-reduced-motion: reduce)` block):
```css
.cv *, .cv *::before, .cv *::after { animation-delay: 0s !important; transition-delay: 0s !important; }
.nudgeCard.is-leaving { transform: none; }
```
Check: `npm run a11y` stays clean in both themes. Hand-check text on gradients; axe can't.
