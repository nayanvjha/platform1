## 24 Dec 2026, HZ-03: a refused claim is changed, not added again

- Additive: `PUT /professionals/me/claims` accepts `id`, the claim being changed or sent again. Without it nothing changes: a kind with many values (qualification, award) adds a new claim for new words. 404 for a claim that is not the caller's; 400 `already_added` when another of their claims has the same words.
- `decided_on` is the day in India.
