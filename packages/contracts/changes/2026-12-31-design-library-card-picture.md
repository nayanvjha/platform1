## 2026-12-31: Design Library card shapes

- Additive: `CollectionItemCard` may carry `picture` (`width`, `height`, `light`), sent only to a
  client that lists `card_picture` in `x-tatva-client-features`. Installed apps parse a card strictly
  and are never sent it. It lets the grids keep each picture's own shape and pick a lighter size.
- Additive: `CollectionItemsQuery` takes `q`, words looked for in a design's own text. An older
  server refuses it, so the server is released before an app that sends it.
