## 31 December 2026: furniture, walls and ceiling designed for a planned bedroom (version bump at merge)

- Additive, behind `lab_room_furnish` (off everywhere). `POST /room/designs` takes an optional `furnish`;
  with it each design may carry `pieces` (furniture and lamps, with sizes and why they work) and
  `surfaces` (wall, ceiling, fan). Without it the answer is as before. Nothing is saved or priced and
  no AI model is asked.
