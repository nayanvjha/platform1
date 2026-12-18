## 19 December 2026, HZ-06 directory v2, part 1 server (version bump at merge)

- Additive. `DirectoryQuery`, `DirectoryCard`, `DirectoryMeta`, `DirectoryList`, `DirectoryRespondsWithin`, `DirectoryPincode`, `DIRECTORY_BUDGET_LABEL`, `DIRECTORY_LANGUAGE_LABEL` for the new route `POST /professionals/directory` (404 while the new switch `mvx_directory_v2` is off; seed 246). `ListProfessionalsQuery`, `SearchProfessionalsBody`, `ProfessionalCard` and `ProfessionalList` are unchanged, so installed apps and the older web read the same answers. Migration 0222 adds three indexes. No legal gate.
