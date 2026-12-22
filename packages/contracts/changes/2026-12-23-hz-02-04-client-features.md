# HZ-02 to HZ-05: three client features, one filter, one setting

- `consent_facts`: `PortfolioConsentDetail.content` carries `area_sqft`, `budget_band` and `scope`
  only for a client that names it. Others read the same facts as the last line of `description`; if
  they do not fit, `can.grant` is false and a grant answers 409 `app_update_needed`.
- `profile_minimum`: `AdminProfessionalRecord` carries `minimum_missing` only for a client that
  names it.
- `AdminProfessionalSearch` gains optional `missing` (one item of the published minimum).
- `review_job`: `AdminJobReview` carries `job` (dates and milestones) only for a client that names it.
- Setting `verification.mandatory_claims` (`MandatoryClaimsSetting`, seed 401): what
  `ProfessionalClaimList.required` answers.
