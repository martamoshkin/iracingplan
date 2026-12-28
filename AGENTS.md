# Project Rules & Tool Usage (iracing_planner)

## Context Budget & Code Discovery (CRITICAL)
Your context window is strictly limited to 24k tokens. NEVER read full source files unless explicitly asked to edit a specific small file.

1. **Always start with the code graph (`codebase-memory`):**
   - Use `get_architecture` first to understand the project layout.
   - Use `search_graph` to locate functions, classes, or variables by name/pattern.
   - Use `trace_call_path` to see how components interact.
   - Use `get_code_snippet` to read ONLY the exact function or block you need.
2. **Avoid full-file reads:**
   - Do NOT run `find`, `Glob`, or `Read` on entire `.js`, `.py`, or `.css` files for exploration.
   - Only use `Read` with explicit `offset` and `limit` (max 100 lines) when inspecting configs (`json`, `html`) or lines missed by the index.
3. **Editing workflow:**
   - Locate target via `search_graph` -> inspect via `get_code_snippet` -> apply targeted `Edit` -> verify.
4. **Keep reasoning concise:**
   - Do not repeat tool outputs in your thoughts. Act immediately after getting graph results.
