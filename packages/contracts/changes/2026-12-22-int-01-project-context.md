## 22 December 2026, INT-01 part 1: the project context (version bump at merge)

- Additive. New file `project-context.ts`: `ProjectContext` (`context_version: 1`), `ProjectContextAudience`, `ProjectContextQuery`, `ProjectRequestBrief`. New route `GET /home-projects/{id}/context?for=self|tatva_ai` (session, 60 a minute, ETag and 304). No switch of its own (it follows `plan_studio`, as the project read does), no migration, no model call. No installed app calls it.
- These objects are deliberately not strict: clients ignore a field added later.
- Deviation 1: no `professional` audience. A professional never learns the home project's id, so they could not call this route. They keep reading `GET /conversations/{id}/project-shares/{shareId}`, which follows the share and its revocation.
- Deviation 2: `request_brief` (room, size, budget band, timeline, place kept by the homeowner) is read from the column HZ-09 adds (migration 0271), key by key, for the owner and editors only. It is never derived from the plan brief's budget or plot.
- Deviation 3: for `tatva_ai` the project's name, room names and all ids are left out too, because homes and rooms are often named after people. A line carrying a phone number, email, pincode or address words is dropped whole.
- Deviation 4: `style_hints` come from the owner's picked interests only. Boards store no style to read.

### Part 2, the phone (22 December 2026)

- New switch `mvx_project_context` (seed 381, off, requires `project_spine` and `plan_generation`). It gates only the project chip and prefill. Builds older than 17 December are never sent the name (`FLAGS_OLD_BUILDS_READ`); later ones skip a name they do not know.
- Screens with the chip, each of which saves into the project it names: Moodboards, New plan, New board, Canvases, Canvas templates. Test: `ProjectChip.test.tsx`. On the web, under the picker each page already has: Canvas, Canvas templates and the Tatva AI start page (`ProjectContextChip.test.tsx`, `studio-history.test.tsx`). Not yet: Tatva AI start on the phone (its flow takes no project), the professionals directory and the enquiry form (HZ-09 owns it).
