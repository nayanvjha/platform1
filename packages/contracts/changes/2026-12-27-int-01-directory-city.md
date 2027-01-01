## 27 Dec 2026: INT-01 FR-6, the project's city in the professionals directory

- Additive: `POST /professionals/directory` takes an optional `city` (a `CitySlug`): only
  professionals who work in an area of that city. Installed apps never send it.
- Additive: `DirectoryFilterKey` gains `city`, answered in `meta.relax` only to a query that sent
  `city`, so an installed app never reads the new value.
- `SavedSearchQuery` leaves `city` out: saved searches are read strictly by installed apps, and the
  city belongs to the project.
