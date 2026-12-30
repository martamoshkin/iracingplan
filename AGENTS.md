# Project Rules (iracing_planner)

## Code discovery
- Find code with `codebase-memory_search_graph`, then read it with `codebase-memory_get_code_snippet`. Never guess symbol names.
- Use `grep` and `read` when the graph finds nothing (HTML, CSS, JSON, strings).
- Search with the built-in `grep` tool, not `grep` or `rg` in the shell.
- Read as much as the task needs, but do not re-read what is already in context.
- Check callers with `codebase-memory_trace_path` before changing a signature.
- Index the project only if it is not indexed or new code is missing from the graph.

## Editing
- Make focused edits and follow the existing code style.
- Verify changes with tests or a build when available.
- If the same step fails twice, explain the problem and ask.

## Output
- Be concise. Do not print whole files or repeat tool output.
- Finish with what changed and anything not verified.
- Do only what was asked.

## Noise
- Skip `node_modules`, `dist`, lock and minified files.
- Keep shell output short, but read full errors.

## Project
Static single-page iRacing training planner: HTML, CSS, vanilla ES modules. No backend, no build step, no npm. Hosted on GitHub Pages. Entry: `js/main.js`. UI text is in Russian.

## Structure and rules
- `js/core`, `domain`, `services`, `components`, `features`; styles in `css/` by area.
- `features` may use `components`, `services`, `domain`, `core`. `components` never import `features`. `core` imports no other layer.
- Inline handlers (`onclick`, `oninput`) must be registered in `js/main.js` via `Object.assign(window, ...)`. When renaming or removing a function, `grep` for its name in HTML strings too.
- No inline styles or scripts in `index.html`. Icons: use `icon()` from `js/core/icons.js`.
- `localStorage` keys are versioned. Do not change stored formats without migration; keep v1 import working.

## Do not
- Do not read `schedule.json` whole (large generated file) or edit it by hand; it comes from `fetch_schedule.py`.
- Do not add dependencies, frameworks or a backend.
- Never log or commit the Todoist token.

## Commands
- Run: `python3 -m http.server 8080` (ES modules do not work over `file://`)
- Update schedule: `python3 fetch_schedule.py` (needs internet)
- Syntax check: `node --check <file.js>` (if Node is installed)