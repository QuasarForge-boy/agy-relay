## Summary

- What does this PR add or refine? (e.g., new community preset in `presets/catalog.json`, workflow refinement, bug fix)

## Checklist

- [ ] `npm run verify` passes locally (including `test/catalog.test.mjs` and UI bundle checks)
- [ ] Zero runtime dependencies added (`src/core/`, `src/mcp/`, `bin/` use only `node:*`)
- [ ] No direct edits to Antigravity `config.json` and no `.asar` / CDP hooks
- [ ] No local paths, usernames, or real credentials included
- [ ] If adding a preset to `presets/catalog.json`, `author` is set to `@your-github-handle`
