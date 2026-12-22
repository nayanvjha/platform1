## 22 December 2026, UX-07 part A: project words and the link resolver (version bump at merge)

- Additive. New file `project-words.ts`: `PROJECT_WORDS`, `projectWord`, `jobTitle`, `ResolvedProjectKind`, `ResolvedProject`. New route, 404 while `mvx_project_words` is off: `GET /resolve/project/{id}` (session) answers `{ kind, id, project_id, href_hint }`, or 404 PROJECT_NOT_FOUND for anything the member may not open. New switch `mvx_project_words` (seed 379, off, requires `project_spine`). No migration. Older apps ignore all of it.
- Deviation 1: the prompt asks for `kind` and `label` on the rows of `GET /me/projects` and `GET /home-projects/{id}/jobs`. They are left off. Installed apps parse both lists with `.strict()`, so an unknown key fails the whole read, and both values are constant per route: a client reads them from `project-words.ts`.
- Deviation 2: `kind: "none"` is not in the contract, because the same prompt asks for 404 when nothing is found.
- Legal gate: none. No new spend. The founder has not yet confirmed the four words.

## 22 December 2026, UX-07 part C: web and console words (version bump at merge)

- Copy only. The founder confirmed the four words on 22 Dec 2026: Project is the homeowner's overall architecture or interior project; Job is an assigned professional engagement or work responsibility; Room design is a room-specific design, concept or Tatva AI redesign; Portfolio work is a professional's showcase of previous or completed work. The `help` texts in `project-words.ts` now say this. No type, route or database name changes.
- `mvx_project_words` goes on in production only after the staging phone walk passes.
