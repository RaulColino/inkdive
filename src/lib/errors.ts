/** The native side reports failures as text. Some start with a word that says what happened. */
const text = (error: unknown) => error instanceof Error ? error.message : String(error);
export const message = (error: unknown) => text(error).replace(/^(?:MISSING|CONFLICT): /, '');
export const isMissing = (error: unknown) => text(error).startsWith('MISSING');
export const isConflict = (error: unknown) => text(error).includes('CONFLICT');
