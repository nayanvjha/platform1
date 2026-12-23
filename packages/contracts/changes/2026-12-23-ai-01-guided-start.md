### AI-01 guided start, web and signed out (additive)

- `GET /workspace/samples` (public): the four Tatva sample rooms (`WorkspaceSampleList`).
- `POST /workspace/projects` takes an optional `source` (`WorkspaceDesignSource`: an idea, a
  moodboard or a sample room). Refused (`source`, `not_available`) while `mvx_ai_designer_entry` is
  off, so nothing changes for an installed app. The design payload is unchanged.
- `designer-flow.ts`: the five steps, words, defaults and summary, shared by phone and web.
