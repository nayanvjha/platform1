## 30 Dec 2026, AI-02: whether a new design kept the room

- Additive, sent only to a client that says `ai_gate`: `WorkspaceConcept.checks.preservation` (`kept`, `drifted` or `unreadable`, in words), `WorkspaceRun.held_count`, `held_reason` and `trying_again`, `AiProgress.again`, and the run code `IMAGE_GATE_HELD` (other clients read `CHECK_FAILED`).
- `ai.checks.preservation.mode` also takes `block`, and `max_auto_retries` (0 or 1, absent means 1). `block` holds nothing until the new switch `mvx_ai_gate_blocking` (stored off, seed 539) is on. The thresholds are placeholders.
