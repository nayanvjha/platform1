# HZ-06 saved directory searches (19 Dec 2026)

Additive. New routes `GET`, `POST /me/saved-searches` and `DELETE /me/saved-searches/{id}`, new
schemas `SavedSearch`, `SavedSearchList`, `SavedSearchCreate`, `SavedSearchQuery` (the directory v2
filters without cursor, limit or count flag), and switch `mvx_saved_searches` (seed 363, off).
Private to the member; up to 10 per member. No existing payload changes. Legal gate: none.
