## 2026-12-23 INT-06: faults 27 to 33 of the phone walk

- New `POST /projects/{id}/start-checklist/project` (`LinkJobProjectBody`): the homeowner puts an
  accepted job that is on no project on one of their own. Once only.
- New `POST /projects/{id}/start-checklist/dates` (`ConfirmDatesBody`): the homeowner says the agreed milestone dates suit
  them. A date moved after that asks again. Column `projects.start_dates_confirmed_at` (0398).
- Both answer `StartChecklist`, whose shape and keys are unchanged. The words of `confirm_start_date`
  are now "Confirm the milestone dates": a job has no start date of its own.
- A job reads a plan only while it is shared in its chat, or when its professional is on the project.
- `JOB_START_WORDS.linkOption` words a project's plan count and last change where one is chosen.
