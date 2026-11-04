// Wrap an async callback so it satisfies Obsidian's void-returning event/handler
// types without leaving a floating promise.
export const handle = (fn: () => Promise<void>) => (): void => { void fn(); };
