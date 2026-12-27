## 27 Dec 2026, AI-12: how a concept was made, and its style for the person it is shared with

- Additive, by client feature: `selection_facts` adds `facts` (style, chosen settings, what changed, the room photo, when it was made) to a chosen room design in `AiSelection`. `concept_style` adds `style` (a name or null) to `SharedRedesign` and `ReceivedRedesign`. Neither is sent to a client that does not list it, nor while saving and sharing is off.
- Additive: `GET /home-projects/{id}/assets/{assetId}/image` and `/link` take `of=source` for the room photo a design was made from. 404 for the professional role and for anything that is not a room design.
