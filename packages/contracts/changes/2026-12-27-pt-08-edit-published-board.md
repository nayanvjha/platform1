## 27 Dec 2026, PT-08: edit a published board

- Additive: `PUT /publications/{id}/items` changes what a published board shows. The page keeps its id and its link. Every item, the statement and the display name are sent again; the answer is the unchanged `Publication` shape. 422 `CANNOT_PUBLISH` with `details.reason` `not_live`, `not_a_board` or `under_review`. 404 while publishing is off.
