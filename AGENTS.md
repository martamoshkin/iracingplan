# Project Rules (iracing_planner)

## Context budget
Context is limited to 24k tokens. Never read a whole file unless it is small and you are about to edit it.

## Code discovery
1. Find symbols with `codebase-memory_search_graph`.
2. Read only the needed block with `codebase-memory_get_code_snippet`.
3. Check callers/callees with `codebase-memory_trace_path` before changing a signature.
4. Use `codebase-memory_get_architecture` only when the task needs the project layout.
5. If the project is not indexed, run `codebase-memory_index_repository` once.
6. If the graph finds nothing (HTML, CSS, JSON, strings), use `grep`, then `read` with `offset` and `limit` (max 100 lines).

## Editing
Make small targeted edits, one file at a time. Verify after editing.

## Output
Be brief. Do not repeat tool output. Do only what was asked.

## Token saving
- No preamble, no summaries, no restating the task.
- Never print file contents or full diffs in replies. Report changed file names and one line each.
- Before `read` or `grep`, check whether the needed code is already in context. Do not re-read it.
- Limit `codebase-memory_search_graph` to 10 results.
- Narrow `grep` by path and file type.
- Filter shell output: `git diff --stat` first, `| tail -30` for tests and builds.
- Never open `node_modules`, `dist`, lock files, minified files, logs or data dumps.
- If a command or edit fails twice, stop and ask.
