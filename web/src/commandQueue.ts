// SPDX-License-Identifier: MIT
// The page's file commands run one at a time (useFileCommands.ts): a command starts only after
// the one before it has finished, so two dialogs or two questions never overlap.

/** Returns `run(job)`: the job starts after every job queued before it has settled. */
export function createCommandQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>) => {
    const next = tail.then(job);
    tail = next.catch(() => {});
    return next;
  };
}
