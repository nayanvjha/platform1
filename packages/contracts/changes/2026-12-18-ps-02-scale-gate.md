## 18 December 2026, PS-02 real scale gate, server (version bump at merge)

- Additive. New feature switch `mvx_plan_scale_gate` (area House plans, requires `spatial_capture`, stored off, seed 230). With it on, `GET` and `PUT /plans/{id}/spatial-capture` answer `state.scaleSet` derived from the plan scene (true only when every image underlay was calibrated from a typed length); a sent `true` on an uncalibrated plan gets 200 and `false`. The stored row is never rewritten. OpenAPI regenerated.
