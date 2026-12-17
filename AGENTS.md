# Engine Forge
Single-page HTML engine-design game. No build step: open index.html in a browser.

## Who edits what
- Claude: index.html only (physics, Campaign, Sandbox, contracts, research, Engine School,
  saving, markup and class names).
- Codex: workshop3d.js (the 3D KSP-style workshop view) and style.css (the whole look).
- Never edit the other one's files. If you need a change there, say so in your pull request.
- index.html holds no CSS: no `<style>` blocks, no `style="..."` and no `element.style` writes.
  The one exception is the lifespan bar width, passed as the custom property `--fill`.
  If a look needs a new hook (a class or a state), Claude adds it in index.html and Codex styles it.

## Modes and saves
The home screen (#home) picks a mode. Each mode keeps its own save; never mix them.
- Sandbox: the original game (office, Engine School, contracts, research, garage, free build).
  localStorage `engineforge.v1`, cloud `data/users/<id>/forge`.
- Campaign: run an engine repair shop (inbox, jobs, parts shop, calendar, upgrades).
  localStorage `engineforge.campaign.v1`, cloud `data/users/<id>/forge-campaign`.
Both modes share the workshop screen (#shop). In Campaign it has the class `is-campaign`
and different tabs (Job, Inspect, Parts, Order, Tune, Machining).

## How the workshop plugs in
index.html loads workshop3d.js. If it defines window.Workshop3D, the game uses it
instead of the old 2D engine drawing:
- Workshop3D.mount(element): called once with the #engbox element. It may return a promise;
  a rejected promise counts as an error.
- Workshop3D.update(design): called whenever the engine design changes. In Campaign this is
  the engine on the stand.
- Workshop3D.tick(rpm, load): called every frame. rpm is 0 when the engine cannot run
  (for example a custom build that is missing parts).
If workshop3d.js is missing or one of these throws, the game falls back to the 2D view.
While the 3D view is live, #engbox has the class `is-3d` (style.css hides the 2D canvas with it).
After a fallback, the 3D view's own elements get `is-hidden`.

### Optional hooks (Campaign diagnosis)
Define these on window.Workshop3D to show what the player is inspecting. Each is optional:
a missing one is skipped, and an error in one is only logged (no fallback to 2D). They are
called after mount() has been called, possibly before its promise resolves.
- `highlight(partId | null)`: glow one part. Called while the player hovers or taps a row in the
  Inspect or Parts tab, and after an inspection. `null` clears it.
- `setCondition({ partId: 'ok' | 'worn' | 'bad', ... })`: what inspections have found so far,
  for tinting parts. Parts not listed are unknown. Called when a job's engine is opened and after
  every inspection or repair. `{}` clears it (also sent when leaving Campaign).
- `onPick(fn | null)`: the game passes a function. Call `fn(partId)` when the player taps a part
  in the 3D view; the game opens the Inspect tab and flashes the matching rows. `null` when
  leaving Campaign: stop calling the old function.

Part ids (stable; the game sends no others):
| id | what it covers |
| --- | --- |
| ignition | spark plugs, ignition coils |
| fuel | carburetor, fuel injectors, fuel sample, the induction slot |
| sensors | airflow sensor, trouble-code scan |
| intake | intake and boost hoses |
| turbo | turbocharger, the boost slot |
| supercharger | supercharger |
| intercooler | intercooler |
| cylinders | compression test, borescope |
| cam | camshaft and valves, VVT solenoid |
| seals | rear main seal, valve cover gaskets |
| gasket | head gasket |
| thermostat, waterpump, radiator | cooling system parts |
| bearings | rod and main bearings |
| pistons, rods, crank, head, block, exhaust | the matching build slots |

A Campaign custom build starts with an empty stand. Until a block is fitted, an overlay
(#engempty, `.stand-empty`, z-index 3) covers #engbox, including the 3D view.

## Class names (style.css)
Ids are stable too; use classes for looks. States are always `is-*` (or `has-*`).

Shared
- `.screen` (each full-screen section: `.home`, `.camp`, `.office`, `.shop`)
- buttons: plain `button`, `.btn-primary`, `.btn-icon` (square icon button), `.btn-tool` (workshop bar)
- `.chip` (pill in a top bar), `.money`, `.num`, `.dim`, `.center`, `.spacer`, `.logo`
- `.modal` (#modal), `.modal-box`, `.modal-title`, `.modal-body`, `.modal-foot`, `.modal-lead`, `.modal-ask`,
  `.check-list` (li `.is-pass` / `.is-fail`), `.result-stars` (span `.is-on`), `.money-note`, `.design-pick`
- `.toast` (#toast, `.is-on` while showing)

Home: `.home`, `.home-inner`, `.home-title`, `.home-sub`, `.mode-grid`, `.mode-card`, `.mode-campaign`,
`.mode-sandbox`, `.mode-save`, `.mode-actions`

Office (Sandbox)
- `.office-bar`, `.hero`, `.hero-text`, `.hero-btn`, `.hero-skip`, `.wrap`, `.section-head`, `.office-foot`
- `.lesson-grid`, `.lesson-card` (`.is-done`, `.is-next`), `.lesson-num`
- `.contract-grid`, `.contract-card` (`.is-locked`, `.is-new`), `.contract-icon`, `.contract-client`, `.contract-lock`,
  `.contract-stars` (span `.is-on`), `.pay`
- `.research-grid`, `.research-card` (`.is-owned`), `.research-need`, `.research-buy`
- `.garage`, `.design-card`, `.design-actions`, `.garage-actions`

Workshop
- `.shop-bar`, `.shop-title`, `.wclock` (Campaign clock), `.wclock-money`, `.shop-main`, `.shop-view`, `.shop-side`
- `.engbox` (`.is-3d`, `.is-hint`), `.dynobox` (`.is-hint`), `.gauges`, `.gauge`, `.stand-empty`
- `.reqs`, `.reqs-head`, `.req` (`.is-pass`, `.is-fail`, `.is-unknown`, `.is-stale`; `.bonus` with `.is-met`), `.req-value`
- `.delta`, `.delta-chip` (`.is-good`, `.is-bad`)
- `.tabs` (buttons use `aria-selected`), `.pane`
- `.control` (`.is-hint` when Engine School points at it), `.control-label`, `.control-value`, `.seg`
  (buttons use `aria-pressed`; `.is-locked`), `.toggle`, `.slider`, `.info`, `.warn`
- `.stats`, `.stat` (b `.is-over` when past a limit), `.life-row`, `.life-label`, `.life-bar`
  (u `.is-good` / `.is-warn` / `.is-bad`, width from `--fill`)
- Engine School coach: `.coach` (`.is-lesson`), `.coach-steps`, `.step-dots` (i `.is-done`, `.is-on`),
  `.coach-task`, `.coach-result`; `.is-pulse` on the button it wants pressed

Campaign hub
- `.camp-bar`, `.camp-name`, `.camp-day`, `.camp-endday`, `.camp-tabs` (`.count` badge), `.camp-body`, `.camp-wrap`, `.empty`
- inbox: `.mail-layout` (`.has-open`), `.mail-list`, `.mail-row` (`.is-unread`, `.is-open`), `.mail-from`, `.mail-day`,
  `.mail-subject`, `.mail-view`, `.mail-head`, `.mail-body`, `.mail-close`, `.mail-empty`, `.badge`, `.badge-new`
- jobs: `.job-card`, `.job-kind`, `.job-title`, `.job-from`, `.job-meta`, `.job-reqs` (li `.is-bonus`), `.job-note`,
  `.job-warn`, `.job-actions`, `.job-expire`, `.job-closed`, `.job-grid`, `.job-tile` (`.is-late`), `.hist`, `.hist-row`,
  `.hist-lost`, `.stars` (span `.is-on`)
- calendar: `.cal-grid`, `.cal-head`, `.cal-day` (`.is-today`, `.is-past`), `.cal-num`, `.cal-ev` with `.ev-due`,
  `.ev-late`, `.ev-part`, `.ev-offer`
- parts shop and stock: `.job-pick`, `.shop-for`, `.shop-cats`, `.part-row`, `.part-name`, `.brand-btns`, `.brand-btn`
  (`.is-locked`), `.inv-list`, `.inv-row`
- upgrades: `.up-grid`, `.up-card` (`.is-owned`), `.up-buy`, `.up-lock`
- Campaign workshop panes: `.job-letter`, `.insp-area`, `.insp-row` (`.is-flash` after a 3D pick), `.insp-res` with
  `.res-ok`, `.res-clue`, `.res-bad`, `.slot-row`, `.fit-btn`, `.drive-list`, `.drive-ok`, `.row-actions`
  (`small.is-missing` marks an empty slot)

## Rules
- Load three.js from a CDN. No build tools.
- Must work on touch screens, including iPad Safari.
- Keep pull requests small: one feature each.
