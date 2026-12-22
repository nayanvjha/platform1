## 22 December 2026, AI-04: the two plain jobs, the rest of the prompt file (version bump at merge)

- Additive, no new switch, no migration. `WorkspaceSettings` and `GenerationSpec` gain optional `job` (`furnish`, `redesign`) and `keep_furniture`; `WorkspaceRun` gains optional `job`; `WorkspaceReading` gains optional `room_state_suggestion` and `confidence_label`, derived from the stored reading with no further model call.
- All are accepted, stored and answered only while `mvx_ai_modes` and `ahs_photo_tools` are both on; otherwise they are dropped and responses carry the earlier keys. The job card words and mappings are shared from `workspace-jobs.ts`.
- A run is refused (`VALIDATION_FAILED`, rule `not_a_room`) before any spend when `mvx_ai_modes` is on and the reading says the photo is not a room.
- Compiler 17 (seed 390, `room_redesign` `c17`, inactive) adds the furnish, replace and keep blocks with their placement rules.
- Deploy order: installed apps parse these answers strictly. Before the switches go on, every app in use must carry these contracts.
- Legal gate: none.
