## 27 Dec 2026: QA-05, who looks after a milestone

- Additive: `Milestone.owner` (`MilestoneOwner`, null for nobody), answered only to a client that
  lists `milestone_owner` in `X-Tatva-Client-Features`. Installed apps read a milestone strictly and
  see no change.
- Additive: `GET /projects/{id}/milestone-owners` (who can be chosen, as far as the reader may see)
  and `PUT /projects/{id}/milestones/{mid}/owner`. No existing write takes or clears an owner.
