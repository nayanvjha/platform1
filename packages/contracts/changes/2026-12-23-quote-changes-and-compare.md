## 2026-12-23 INT-05, INT-06: faults 17 to 22 of the phone walk

- Additive, only for clients that send `compare_accepted`: `JobQuoteCompare.jobs[].accepted`
  (`{ option }`) when that quote is the agreed one. For every client its `total` and `tax` now
  include the fee chosen with the acceptance, and `fee_options` is empty, so an agreed quote is
  compared at the amount that was agreed.
- `JobQuoteCompare.rooms[].room` keeps the spelling of the first quote that names the room.
- `storeProblems` also names a milestone dated before the one above it, which the server refuses to
  store. `saveRefusal` puts a refused save in words, so it is never blamed on the connection.
- `quoteChanges` lists what two versions of a quote say about fee options, milestones and GST.
- A quantity reads "running ft", never the stored `running_ft`.
- No contract change, noted here because it ships together: the words in a moodboard PDF with a
  footer stand on the picture again (fault 23).
