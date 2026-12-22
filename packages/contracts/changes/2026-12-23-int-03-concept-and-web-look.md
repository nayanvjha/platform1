# INT-03 and HZ-08: concept looks, the look on a web request, saved professionals

Additive. `LookQuery` gains optional `concept_id` (one source only: board, photo or concept).
`ConsultationCreate` gains optional `look` (`EnquiryLookInput`), stored exactly as on
`CreateConversation`, behind `mvx_look_search`. No response changes.

`POST /home-projects` (and the other ways a project is made, not a copy) moves the member's saved
professionals onto the new project's shortlist while `mvx_shortlist` is on. No shape changes.
