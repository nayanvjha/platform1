# Contract change fragments

From 18 Dec 2026, a pull request that changes the contracts adds **one new file here** instead of
editing the top of `../CHANGELOG.md`. Two PRs that each prepend to the changelog always conflicted;
two PRs that each add their own file never do.

- Name: `YYYY-MM-DD-<short-slug>.md` (for example `2026-12-18-ai-10-allowance.md`).
- Content: the same as a changelog entry: a `##` heading with the date and the prompt, then the
  bullet points (Additive or Breaking, what changed, and why).
- `CHANGELOG.md` keeps everything before 18 Dec 2026. Fragments are folded into it at a version
  bump, oldest first, and then deleted.
