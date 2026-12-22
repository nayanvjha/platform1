## 19 December 2026, PS-06 upload a plan into a home project (version bump at merge)

- Additive. New feature switch `mvx_plan_upload_in_project` (area House plans, requires `plan_input`, stored off, seed 233). No legal gate applies. `CreatePlan` (`POST /plans`) takes an optional `source: "upload"`; with the switch on, version 1 of such a plan is recorded with kind `import` and the note "Uploaded plan". Clients send the field only while the switch reads on, because older servers refuse unknown keys. No response shape changed. OpenAPI regenerated.
