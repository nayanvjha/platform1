# MB-05: palettes, finishes and recolour

- New `GET /canvas/palettes?style=` (`mvx_moodboard_palette`): three Tatva colour stories and the 15 styles, each colour named. Off: 404 FEATURE_OFF.
- A shape or page `fill` may be a hex as well as a named colour. Installed apps read props as open records and draw their named fallback for a hex.
- A swatch may hold `finish` (`finish_id`, `name`, `family`, `surface`). Its name and colour are also in `name` and `hex`, so installed apps show it.
