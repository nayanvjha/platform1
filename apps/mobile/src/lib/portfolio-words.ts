import { PORTFOLIO_LIMITS } from '@tatva/contracts';
import { useCallback } from 'react';
import { featureOn, useFeatureSnapshot } from './features';
import { useProjectWords } from './project-words';

/**
 * UX-07: a professional's past work is portfolio work. While `mvx_project_words` is on, each phrase
 * below that calls a portfolio item a "project" is shown as its new phrase; off, every string is
 * exactly as before. Phrases are matched whole, where they are shown; nothing is rewritten by
 * pattern, and what a person typed is never passed through. Hindi is not mapped.
 */
const {
  images_per_project_max: MAX,
  title_min: TITLE_MIN,
  title_max: TITLE_MAX,
} = PORTFOLIO_LIMITS;

/** "A project can have up to 20 photos. 3 were added.", one entry for each count. */
const pickerLines = Object.fromEntries(
  Array.from({ length: MAX + 1 }, (_, n) => {
    const added = `${n} ${n === 1 ? 'was' : 'were'} added.`;
    return [
      `A project can have up to ${MAX} photos. ${added}`,
      `This work can have up to ${MAX} photos. ${added}`,
    ];
  }),
);

export const PORTFOLIO_WORDS: Readonly<Record<string, string>> = {
  // Tabs, titles and buttons.
  Projects: 'Portfolio work',
  'Add project': 'Add work',
  'Add a project': 'Add portfolio work',
  'Edit project': 'Edit work',
  'Hide project': 'Hide work',
  'Delete project': 'Delete work',
  'Project name': 'Work name',
  'Project title': 'Work title',
  'Project facts': 'Work facts',
  'Name your project': 'Name your work',
  'Type in a project and add your own photos.': 'Type in the details and add your own photos.',

  // Portfolio tab.
  'Add your first project.': 'Add your first piece of work.',
  'Import a finished job or add one.': 'Import a finished job or add work yourself.',
  "Published projects go public when you're verified.":
    "Published work goes public when you're verified.",
  'No projects with this status.': 'No portfolio work with this status.',
  'Hide your only published project?': 'Hide your only published work?',
  "This project can't be shown yet": "This work can't be shown yet",
  'Project deleted.': 'Work deleted.',
  'Loading your projects': 'Loading your portfolio work',
  "Our team is checking a photo in this project. We'll notify you.":
    "Our team is checking a photo in this work. We'll notify you.",

  // Editor.
  'Add photos from this project. Start with your best one; it becomes the cover.':
    'Add photos of this work. Start with your best one; it becomes the cover.',
  'This project is being reviewed by Tatva. You can still edit it or delete it.':
    'This work is being reviewed by Tatva. You can still edit it or delete it.',
  "Tatva hid this project. It can't be published again.":
    "Tatva hid this work. It can't be published again.",
  "Held for review. Our team is checking a photo. The rest of the project is saved; we'll notify you.":
    "Held for review. Our team is checking a photo. The rest of your work is saved; we'll notify you.",
  'Hide the project or save it as a draft to remove it.':
    'Hide this work or save it as a draft to remove the photo.',
  'It will be deleted from the project.': 'It will be deleted from this work.',
  "We couldn't load this project": "We couldn't load this work",
  'Loading the project': 'Loading this work',

  // First portfolio work (onboarding).
  'Add at least 3 photos from one project. You can add more projects later.':
    'Add at least 3 photos of one piece of work. You can add more work later.',
  [`Give the project a name of ${TITLE_MIN} to ${TITLE_MAX} characters.`]: `Give this work a name of ${TITLE_MIN} to ${TITLE_MAX} characters.`,
  'Name your project to continue': 'Name your work to continue',
  'Loading your project': 'Loading your work',
  "We couldn't load your project": "We couldn't load your work",

  // Photo help, limits and errors.
  'Start with at least 3 photos from one project.':
    'Start with at least 3 photos of the same work.',
  [`A project can have up to ${MAX} photos. Choose your best.`]: `You can add up to ${MAX} photos here. Choose your best.`,
  [`A project can have up to ${MAX} photos. Remove one to add another.`]: `This work can have up to ${MAX} photos. Remove one to add another.`,
  [`A project can have up to ${MAX} photos.`]: `This work can have up to ${MAX} photos.`,
  ...pickerLines,
  'That photo is already in this project.': 'That photo is already in this work.',
  "This project isn't available": "This work isn't available",
  "This project isn't available. It may have been deleted.":
    "This work isn't available. It may have been deleted.",
  "We couldn't load your projects": "We couldn't load your portfolio work",
  'Your project is saved as a draft. Try again.': 'Your work is saved as a draft. Try again.',
  "This project can't be published yet": "This work can't be published yet",
  "We couldn't delete this project": "We couldn't delete this work",
  'Pick two different photos from this project.': 'Pick two different photos from this work.',
  'This photo is used in a portfolio project. Remove it there first.':
    'This photo is used in your portfolio work. Remove it there first.',
  'That photo is in another project. Choose a different photo.':
    'That photo is already used elsewhere in your portfolio. Choose a different photo.',
  'This project changed. Reload it and try again.': 'This work changed. Reload it and try again.',

  // Import from a job, and the client's permission.
  'You changed this project after your client agreed. Ask again before you publish.':
    'You changed this work after your client agreed. Ask again before you publish.',
  'Ask the client of the job this project was imported from.':
    'Ask the client of the job this work was imported from.',
  'Ask the client of the job this project came from before you publish it.':
    'Ask the client of the job this work came from before you publish it.',
  'Choose the job this project came from': 'Choose the job this work came from',
  'You changed this project after asking. Ask again before you publish.':
    'You changed this work after asking. Ask again before you publish.',
  'You have already asked about this project.': 'You have already asked about this work.',
  "Only you see where this project came from. Homeowners browsing your portfolio do not, and the homeowner's name and address are never shown.":
    "Only you see where this work came from. Homeowners browsing your portfolio do not, and the homeowner's name and address are never shown.",

  // Home, profile and Community.
  'Homeowners find you through search. Among professionals who match a search, those with complete profiles and recent projects are listed first.':
    'Homeowners find you through search. Among professionals who match a search, those with complete profiles and recent portfolio work are listed first.',
  'Complete profiles with recent projects are listed first in search.':
    'Complete profiles with recent portfolio work are listed first in search.',
  'Publish your first project': 'Publish your first piece of work',
  'Add at least 3 project photos': 'Add at least 3 photos of your work',
  'Your project photos are being checked': 'Photos of your work are being checked',
  'Your first project will appear here once it is published':
    'Your first piece of work will appear here once it is published',
  'Clients can open your projects once your profile is listed.':
    'Clients can open your portfolio work once your profile is listed.',
  'Loading projects': 'Loading portfolio work',
  'No projects published yet': 'No portfolio work published yet',
  'Projects appear here when a verified professional publishes their work.':
    'Portfolio work appears here when a verified professional publishes it.',
  "Projects didn't load": "Portfolio work didn't load",
};

/** The two P-07 lines that carry a count of any size, as they read while the switch is on. */
export const PORTFOLIO_COUNT_LINES = {
  drafts: (n: number) =>
    n === 1
      ? '1 draft is not shown. Homeowners see published work only.'
      : `${n} drafts are not shown. Homeowners see published work only.`,
  held: (n: number) =>
    n === 1 ? '1 piece of work is held for review.' : `${n} pieces of work are held for review.`,
} as const;

export function portfolioWords<T extends string | null | undefined>(text: T, on: boolean): T {
  if (!on || typeof text !== 'string' || !Object.hasOwn(PORTFOLIO_WORDS, text)) return text;
  return PORTFOLIO_WORDS[text] as T;
}

/** The phrase as this member should read it; stable until the switch changes. */
export function usePortfolioWords() {
  return usePhrases(useProjectWords());
}

/**
 * The same, for a part drawn inside a screen that already uses `usePortfolioWords`: it takes the
 * switches as that screen read them, so drawing the part asks the server for nothing.
 */
export function usePortfolioWordsAsRead() {
  return usePhrases(featureOn(useFeatureSnapshot(), 'mvx_project_words'));
}

function usePhrases(on: boolean) {
  return useCallback(
    <T extends string | null | undefined>(text: T): T => portfolioWords(text, on),
    [on],
  );
}
