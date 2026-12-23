## 19 December 2026, AI-09 Shop the look, server (version bump at merge)

- Additive. New feature switch `mvx_ai_shop_look` (area Room photo and Tatva AI, requires `ai_workspace`, stored off, seed 310).
- New route `GET /workspace/projects/{id}/concepts/{outputId}/shop-the-look?category=` answering `ShopTheLook` (`items`: up to 6 named items, each with up to 3 `ConceptSimilarProduct`; `matching` on or off; `price_display` not_shown). A new route, so the answer of `GET .../products` that installed apps and the older web read is unchanged. 404 while the switch is off; 400 for an unknown category.
- No model call, no price, no new table. Legal gate: none.
