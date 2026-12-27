## 27 Dec 2026, PT-08 and PT-10: publish a Tatva AI concept, and report a published page

- Additive: `POST /publications` takes `kind: 'ai_concept'` (one of the member's own Tatva AI pictures that passed its check). `GET /publications` still answers boards only; `?kind=ai_concept` asks for concepts, so installed apps never meet the new kind.
- Additive: `GET /publications/concepts` lists published concepts for the "Made with Tatva AI" collection; `GET /publications/{id}/public` answers a concept with one `picture` item.
- Additive: `publication` is a report target (`POST /reports`, by the page's id), a staff case and a `POST /admin/restore` target. 404 while publishing is off or the page is not live; 422 for one's own.
