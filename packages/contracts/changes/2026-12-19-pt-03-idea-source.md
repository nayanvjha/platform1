## 19 December 2026, PT-03 source labels on ideas (version bump at merge)

- Additive. `IdeaSourceCode`, `IdeaSource`, `IDEA_SOURCE_LABEL` and `ideaSourceLabel(facts)`: the one rule for where an idea's picture came from (a matched Tatva AI run, another tool's declaration while `smc_provenance_labels` is on, the professional's AI declaration, a licensed channel, a published portfolio project with rights, otherwise "Source not stated").
- Additive, optional: `Idea.source` and `Idea.place`; `RelatedIdeas.relaxed`. Sent only while `mvx_idea_source_labels` is on and only to a client listing `idea_source` (new `CLIENT_FEATURE.ideaSource`) in `x-tatva-client-features`, because installed builds parse ideas with `.strict()`.
- New switch `mvx_idea_source_labels` (seed 233, off). Legal gate: none of its own; the other-tool words stay behind `smc_provenance_labels` (counsel wording OD-15).
