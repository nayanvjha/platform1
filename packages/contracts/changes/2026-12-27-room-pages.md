## 27 Dec 2026: one bedroom, kept, sent and compared

- Additive: `POST /room/step`, `POST /room/drawing` (`lab_room_page`); `GET /home-rooms`, `GET` and
  `PUT /home-rooms/{id}` (`lab_room_save`); `GET /home-rooms/{id}/share-preview`,
  `POST /home-rooms/{id}/send`, `GET /home-rooms/{id}/shares`, `POST /room-shares/{id}/withdraw`,
  `GET /conversations/{id}/rooms` (`lab_send_room`); `POST /home-rooms/{id}/quotation-check`
  (`lab_quote_check`). Every switch is off everywhere, and each route answers 404 while it is off.
- Additive: the switches above and `lab_room_looks`.
