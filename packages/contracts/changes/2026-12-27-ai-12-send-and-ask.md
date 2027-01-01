## 27 Dec 2026, AI-12: a sent design is a card, and can go to a person on the home project

- Additive, by message kind: `redesign` in `MessageKind` and `EXTRA_MESSAGE_KINDS`, with `Message.redesign`. Sent only to a client that lists it in `x-tatva-message-kinds`; every other client keeps the text line it reads today.
- Additive: `GET` and `POST /rooms/versions/{versionId}/people` (who on the home project can have this design, and send it to one of them with a note) and `GET /rooms/sent-to-me/{shareId}` (what that person sees). 404 while saving and sharing is off.
- Additive: notice `NTF-63` tells a person that somebody sent them a design.
- New shared words: `CONCEPT_MESSAGE_NOTE` and `withConceptNote`, the line a consultation request starts with when a concept comes along. The request itself is unchanged.
