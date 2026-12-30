## 30 Dec 2026, PT-05: a shared board opens on the web

- Additive, behind the new switch `mvx_board_link_view` (stored off, seed 538). `GET /shared/board/{token}` answers `BoardLinkView` without a sign-in while a view-only link is live; every other case is the same 404.
