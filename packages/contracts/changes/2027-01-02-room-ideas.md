## 2 January 2027: ideas for a planned bedroom, written by Tatva AI (version bump at merge)

- Additive, behind `lab_room_ideas` (off everywhere). `POST /room/ideas` gives up to three ideas written from
  the person's own words, or why there are none. `POST /room/picture` takes `design.ideas` (the id that came
  with them) to make a picture of one. Such a picture is compared with the drawing of the room by a second
  model before it is shown.
