# INT-08: notice links open their own screen

- No schema change. `readPushData` also accepts a link that ends in `?plan=<id>` or `?thread=<id>`; any other query is still refused, so the notice opens the notification centre.
- Older apps keep opening the notification centre for these links.
