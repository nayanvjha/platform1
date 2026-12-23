# INT-08: job notices and quiet hours

- New switch `mvx_journey_notices`, off everywhere. Older builds are not sent its name.
- Notice codes NTF-26 (the homeowner opened the estimate, in the app only) and NTF-27 (a milestone is due in two days, in the app and as a push). NTF-86, a home project invitation, also pushes.
- Codes keep the `NTF-` and two digits shape and the `messages` group, so installed apps read them. No route or field changes.
