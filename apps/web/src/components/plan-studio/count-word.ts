/** "1 room", "2 rooms". Regular plurals only. */
export const countWord = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
