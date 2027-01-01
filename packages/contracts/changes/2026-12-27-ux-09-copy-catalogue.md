## 27 Dec 2026, UX-09 FR-1 to FR-3: the copy catalogue

- Additive, no route changes: `@tatva/contracts/copy` (the entry shape, `defineCopy`, `createT`) and one entry point per namespace: `/copy/nav`, `/copy/create`, `/copy/home`, `/copy/states`, `/copy/labels`; `/copy/all` for the phone. The main entry point keeps `HONESTY_LABELS`, `STATE_COPY`, their Hindi and `AI_CONCEPT_LABEL`, now built from the catalogue, word for word as before.
- Additive, the other five namespaces: `/copy/journey`, `/copy/ai`, `/copy/quote`, `/copy/job`, `/copy/errors`, moved word for word from the phone's own files. The main entry point does not carry them, and `QUOTE_WORDS` stays there as it was.
