# Engine Forge
Single-page HTML engine-design game. No build step: open index.html in a browser.

## Who edits what
- Claude: index.html only (physics, contracts, research, Engine School, saving, UI).
- Codex: workshop3d.js only (the 3D KSP-style workshop view).
- Never edit the other one's file. If you need a change there, say so in your pull request.

## How the workshop plugs in
index.html loads workshop3d.js. If it defines window.Workshop3D, the game uses it
instead of the old 2D engine drawing:
- Workshop3D.mount(element): called once with the #engbox element
- Workshop3D.update(design): called whenever the engine design changes
- Workshop3D.tick(rpm, load): called every frame
If workshop3d.js is missing or throws an error, the game falls back to the 2D view.

## Rules
- Load three.js from a CDN. No build tools.
- Must work on touch screens, including iPad Safari.
- Keep pull requests small: one feature each.
