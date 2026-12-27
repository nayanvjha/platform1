import type { BoardMembers, BoardPrivacyState } from '@tatva/contracts';

/**
 * PT-05: who is on the board opened last, and who can see it, so its Share page is whole when it
 * opens and nothing on it moves. The page always reads both again. One board, in memory only:
 * people's names are never put on disk here, and they go with the session (`auth.tsx`).
 */
interface Kept {
  boardId: string;
  people?: BoardMembers;
  privacy?: BoardPrivacyState;
}

let last: Kept | null = null;

export function keepBoardPeople(boardId: string, read: Omit<Kept, 'boardId'>): void {
  last = { ...(last?.boardId === boardId ? last : null), ...read, boardId };
}

export const keptBoardPeople = (boardId: string): Kept | null =>
  last?.boardId === boardId ? last : null;

export function forgetBoardPeople(): void {
  last = null;
}
