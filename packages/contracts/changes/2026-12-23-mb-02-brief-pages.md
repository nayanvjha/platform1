# MB-02: brief, page shapes and template filters

- `POST /canvas/documents`: `brief.page_size` (`4_3`, `a4`, `9_16`) starts on a page of that shape. Off or absent, unchanged.
- `POST /canvas/templates/{id}/apply`: optional `brief`, kept on the first page.
- `GET /canvas/templates`: optional `page_size` and `palette` (the id of a ready palette).
- A frame may hold `brief`. A shared link never carries it.
- A 4:3 page is stored as a custom size, so installed apps can read it.
