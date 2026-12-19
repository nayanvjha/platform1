## 19 December 2026, PT-05 collaborative boards, part 3 (version bump at merge)

- Additive. Notice code NTF-61 (a board invitation, group `messages`): an in-app notice and a push on every ready Android and iPhone device, fixed text with no name and no board title, deep link `/boards/invitations` (now in `PUSH_LINK_ROUTES`; an older app that does not know the route opens its notification centre). The code stays in the two-digit space the installed apps parse.
- `BoardAddedBy` items gain `mine` (true when the caller added the item). The route is new in this stack and no installed app reads it. The phone gains `/boards/member/[id]` and the privacy control; no other shape changes.
- No new switch (uses `mvx_board_collab`, seed 242). Legal gate: none.
