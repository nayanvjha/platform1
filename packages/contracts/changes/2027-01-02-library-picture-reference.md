## 2027-01-02: a library picture as a Tatva AI reference

- Additive: `CollectionItemDetail` may carry `ai_reference: true`, and `ReferenceSource.kind` may be
  `collection_item`. Both are sent only to a client that lists `library_references` in
  `x-tatva-client-features`: installed apps parse the detail strictly and the kinds closed.
- `POST /workspace/projects/{id}/references` takes `source: { kind: 'collection_item', id }`. An older
  server refuses it, so the server is released before an app that sends it.
