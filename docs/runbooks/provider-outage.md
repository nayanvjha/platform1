# Runbook: a Tatva AI provider is down or slow

Written for G-26 (26 Nov 2026).

## How you find out
- Members see "This took too long, so we stopped it" or "The image service is busy" on Tatva AI runs.
- Console: **Tatva AI and media > Tatva AI spend** shows many failed runs for one capability this month; **Tatva AI runs** filtered by Failed shows `PROVIDER_UNAVAILABLE` or `TIMED_OUT`.
- The provider's own status page.

## What to do
1. Confirm it is the provider and not Tatva: check the provider status page, and the Queues page for a backed-up `ai` queue.
2. To stop new runs of one capability: in the console **Tatva AI settings**, pause the capability (super admin, reason). To stop all Tatva AI: turn on the kill switch. Members then see "not available right now" instead of failures. Nothing is charged for failed runs (credits are charged only when a run stores something).
3. If a fallback adapter is configured for the route (`ai.routes`), it takes over automatically after the retry ladder; check Tatva AI runs for the fallback provider name.
4. When the provider is back, unpause. Failed runs are not retried automatically; members try again.
5. Note the start and end times for the monthly cost reconciliation.

## Tatva AI furniture parts and photo tools (AHS-P11.3, 13 Dec 2026)
- **Claude down (`part_model`):** Sentry shows `part_model turn failed: model` (tag `model_id`); members get a question saying it is not available. Pause `part_model` only in **Tatva AI settings** (see [geometry-executor.md](geometry-executor.md)). 3D previews of pieces already modelled keep working: they do not call Claude.
- **Gemini down (photo tools; `ahs_photo_tools` is off everywhere today, so this applies once staff turn it on):** failed image runs by model and error code are in [sql/ahs-health.sql](sql/ahs-health.sql) query 6. Pause the image capability in **Tatva AI settings** as above. The output checks I-01 to I-04 are not built yet, so there is no per-check signal.
- Members are not charged credits for failed runs. Whether a failed provider call still counts against the monthly envelope depends on the cost the run recorded: check query 5 of [sql/ahs-health.sql](sql/ahs-health.sql).
