## 28 December 2026, a firm's own check on its first page and in the proposal (lab copy only, version bump at merge)

- `FirmTodayKind` gains `quote_wrong` and `check_quote`; `FirmToday` gains `has_jobs`. Behind `lab_firm_today`.
- `ProposalSummary` gains `check` (`needed`, `right`, `wrong`, or null where no check is asked for). Behind `lab_proposal`.
- `GET /firms/{firmId}/intelligence/projects`: `total_paise` is null while `lab_cost_sheet` is on. The quick estimate is not the firm's price.
