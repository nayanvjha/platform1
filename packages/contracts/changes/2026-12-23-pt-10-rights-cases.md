## 23 December 2026, PT-10: the open rights cases a member can answer (version bump at merge)

- Additive, behind the existing `mvx_rights_notice` (off everywhere until counsel signs). New:
  `GET /me/rights-cases` (`MemberRightsCaseList`): what the content is, since when, and whether the
  member answered. It never says who complained. `POST /me/removals/{id}/counter-notice` is unchanged.
