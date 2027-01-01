## 2027-01-02: a library picture as a Tatva AI reference

- Additive: `CollectionItemDetail` may carry `ai_reference: true`, and `ReferenceSource.kind` may be
  `collection_item`. Both are sent only to a client that lists `library_references` in
  `x-tatva-client-features`: installed apps parse the detail strictly and the kinds closed. Another
  client gets the reference without `source`, so the design still opens there.
- `POST /workspace/projects/{id}/references` takes `source: { kind: 'collection_item', id }`. An older
  server refuses it, so the server is released before an app that sends it. Generating, editing and
  reading again answer 403 `library_rights` once the picture's rights were withdrawn.
- The server now reads 80 words (1600 characters) of `x-tatva-client-features`, from 40 (800): the app
  had reached 40. New words go last, so an older server drops only those.
- New words in the `ai` copy namespace (`ai.library.*`), English with a Hindi draft.
