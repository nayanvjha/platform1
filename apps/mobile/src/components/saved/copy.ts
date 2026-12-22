import type { BoardLink } from '@/lib/from-boards';

const boards = (n: number) => (n === 1 ? '1 board' : `${n} boards`);

/** UX-06: the words of the Saved space's step from boards to a home project. */
export const SAVED = {
  turnInto: 'Turn these into a project',
  turnIntoLine: 'Keep your saves together, ready to design and share.',
  addTo: 'Add to project',
  addToLine: (n: number) => `${boards(n)} not in a project yet.`,
  offline: "You're offline. Connect to add boards to a project.",

  newTitle: 'Make a project from your saves',
  existingTitle: 'Add to an existing project',
  boards: 'Boards',
  board: (name: string, items: number) => `${name}, ${items === 1 ? '1 item' : `${items} items`}`,
  /**
   * Said before the member decides. A linked board shows its title and cover to everyone on the
   * project; opening it stays with its owner and the people invited to the board.
   */
  linkLine:
    'Your boards stay in Saved. People on the project see each board’s name and cover, but cannot open it unless you share the board with them.',
  pickOne: 'Choose at least one board.',
  max: (n: number) => `Up to ${n} boards at a time.`,
  create: 'Create project',
  creating: 'Creating',
  toExisting: 'Add to an existing project',
  toNew: 'Make a new project',
  pickProject: 'Choose a project',

  created: (n: number) => `Project created with ${boards(n)}`,
  added: (n: number, project: string) => `Added ${boards(n)} to ${project}`,
  already: 'Already in this project',

  inProject: (links: readonly BoardLink[]) =>
    links.length === 1
      ? `In project: ${links[0]!.projectName}`
      : `In project: ${links[0]!.projectName} and ${links.length - 1} more`,
  unlink: (project: string) => `Unlink from ${project}`,
  notesTitle: 'From your saves',
  likedBecause: (note: string) => `Liked because: ${note}`,
  notesLine: 'Only you see these.',
  unlinkFailed: 'That did not work. Try again.',
} as const;
