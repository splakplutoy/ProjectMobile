# Local Markdown issue tracker

Keep each feature's spec and tickets in `.scratch/<feature-slug>/`.

- Save the spec as `spec.md`.
- Create one file per ticket at `issues/<NN>-<slug>.md`, starting at `01`.
- Record triage in a `Status:` line near the top. Use the values in `triage-labels.md`.
- Append ticket discussion under `## Comments`.

To publish a spec or ticket, create its Markdown file. To fetch a ticket, read its file in the feature's `issues/` directory.

## Wayfinder

- Keep the map at `.scratch/<effort>/map.md` with `Notes`, `Decisions-so-far`, and `Fog` sections.
- Keep child tickets at `.scratch/<effort>/issues/<NN>-<slug>.md`. Put the question in the body and use `Type:` with `research`, `prototype`, `grilling`, or `task`.
- Use `Blocked by: NN, NN` for dependencies. Pick the first open, unblocked, unclaimed child by number. Every listed dependency must be resolved.
- To claim a child, save `Status: claimed` before starting. To resolve it, append `## Answer`, set `Status: resolved`, and add a summary and link under `Decisions-so-far` in the map.
