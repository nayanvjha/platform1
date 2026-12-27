## 27 Dec 2026: INT-03, nearby cities for a look

- Additive: `LookResults.widened` names the nearby cities added when fewer than 3 professionals match
  in the chosen city. Sent only to a client that lists `look_nearby` (`CLIENT_FEATURE.lookNearby`),
  because installed apps parse the answer strictly. New: `LOOK_FEW`, `LOOK_WIDENED_LINE`.
