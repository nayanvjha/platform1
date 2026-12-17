import { localised } from '@/lib/i18n';
import type { PartAssistError } from '@tatva/design';

/**
 * AHS-P08.4 (D-AHS-13, C20): the words of a Tatva AI part proposal on the phone. The person's
 * button is "Accept change", never "Approve", "Approve design" or "Sign off": accepting is the
 * person's own edit to the plan, not a professional's check. The sentences follow the web panel's
 * (`ASSIST_COPY` in the web 3D editor), so a person who meets one on the web reads the same on the
 * phone. No sizes are written here; every number comes from the plan, in the person's units.
 */
export const PART_PROPOSAL = localised({
  en: {
    // "Waiting for you" on the Tatva AI home
    waiting: 'Waiting for you',
    waitingLine: (summary: string) => summary,
    waitingFor: (plan: string) => `For: ${plan}`,
    waitingA11y: (summary: string, plan: string) =>
      `Tatva AI change waiting for you, ${summary}, for ${plan}`,
    savedOnPhone: (when: string) => `Saved on this phone, ${when}`,
    // The review
    title: 'Here is the change',
    proposedBy: 'Proposed by Tatva AI',
    nothingYet: 'Nothing has changed yet. The plan changes only when you accept this.',
    before: 'Before',
    after: 'After',
    beforeLine: (version: number) => `Plan version ${version}`,
    afterLine: 'With this change',
    sizeLine: (w: string, d: string, h: string) => `${w} wide, ${d} deep, ${h} high`,
    changes: 'What changes',
    noChange: 'This suggestion would not change the piece.',
    elseMoves: 'What else moves',
    elseNothing: 'Nothing else moves.',
    elseSome: (names: string) => `Also changes: ${names}.`,
    checks: 'Checks',
    checkPass: 'Checks passed.',
    checkFail: 'A check found a problem.',
    checkIncomplete:
      'Checked on the plan. The detailed check of the parts runs when the 3D preview is built.',
    problem: 'Problem',
    check: 'Check',
    note: 'Note',
    repairs: (n: number) =>
      `Tatva AI corrected its suggestion ${n === 1 ? 'once' : `${n} times`} to pass the checks.`,
    // Buttons
    accept: 'Accept change',
    accepting: 'Accepting the change',
    reject: 'Reject',
    rejecting: 'Turning it down',
    askDifferent: 'Ask for a different change',
    askLabel: 'Your change',
    askPlaceholder: 'For example: make the table 1500 mm wide',
    askSend: 'Ask Tatva AI',
    asking: 'Tatva AI is working on your change. Nothing has changed yet.',
    askCancel: 'Never mind',
    askPieceHeading: 'Ask Tatva AI to change this piece',
    askSaveFirst: 'Save your changes first. Tatva AI works on the saved plan.',
    question: 'Tatva AI asks',
    route: 'Moving or adding a piece is a plan change. Use Edit plan for that.',
    routeHere:
      'Moving or adding a piece is a plan change. Use the buttons here, or Add a piece in the room.',
    // Done
    accepted: (version: number, from: number) =>
      `Change accepted and saved as version ${version}. Version ${from} is still kept.`,
    acceptedNote: 'This is your edit to the plan, not a professional check of the design.',
    openPlan: 'Open the plan',
    done: 'Done',
    rejected: 'Suggestion turned down. The plan is unchanged.',
    // States that are not the review
    loading: 'Opening the change',
    viewOnly: 'Only the plan owner and editors can accept or reject a change.',
    decideOff: 'Plan changes from this phone are switched off for now. Nothing has changed.',
    gone: 'This suggestion is not available any more. Nothing has changed.',
    tooNew: 'This plan was made with a newer version of Tatva. Update the app to review it.',
    retry: 'Try again',
    reviewAgain: 'Review again',
    expiresAt: (when: string) => `Kept until ${when}.`,
    offlineReason: 'You are offline',
    errors: {
      offline: 'Waiting for the network. Nothing has changed yet.',
      unavailable: 'Tatva AI is not available right now. Nothing has changed.',
      limit: 'You have used all your Tatva AI changes for now. Nothing has changed.',
      conflict: 'Someone changed this. Review again.',
      expired: 'This suggestion has expired. Nothing has changed. Ask again for a fresh one.',
      checks_failed: 'The checks found a problem with this change, so nothing changed.',
      failed: 'That did not work. Nothing has changed.',
      no_longer_fits: 'This suggestion no longer fits the plan as it is now. Nothing has changed.',
    } satisfies Record<PartAssistError, string>,
  },
});

/** AHS-P08.4 (section 15.3): the Tatva AI home's other two groups. */
export const HOME = localised({
  en: {
    continue: 'Continue',
    start: 'Start',
    savedOnPhone: (when: string) => `Saved on this phone, ${when}`,
    plan: (version: number, in3d: boolean) =>
      in3d ? `Plan v${version} in 3D` : `Plan v${version}`,
    stale: (version: number) => `Out of date, from v${version}`,
    making: 'Tatva AI is making pictures now',
    picture: 'Room pictures',
    redesign: 'Redesign a room photo',
    see3d: 'See my home in 3D',
    ask: 'Ask Tatva AI',
  },
});
