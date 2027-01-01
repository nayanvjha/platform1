## 27 Dec 2026, HZ-06 FR-7: a saved search for one project, and counts beside active filters

- Additive: `POST /me/saved-searches` takes `home_project_id`, one of the member's own home projects (404 otherwise). `home_project` (`id`, `name`, or null) is answered only to a save that sent the key and to `GET /me/saved-searches?include=project`, so installed apps keep the shape they read.
- `POST /professionals/directory`: `meta.relax` also has counts while something still matches: one entry for each active filter whose removal would show more people. Same shape; before, it was filled only when nothing matched.
