/** Keep the first requests close to the reading position. Interleave each
 * window so the first row of each response covers the next few words. */
export async function runTutorQueue<T>(
  entries: T[], online: boolean, controller: AbortController, load: (group: T[]) => Promise<void>,
) {
  const size = online ? 8 : 3;
  const parallel = online ? 6 : 1;
  let next = 0;
  let groups: T[][] = [];
  function take() {
    if (!groups.length && next < entries.length) {
      const window = entries.slice(next, next + size * parallel);
      next += window.length;
      const count = Math.min(parallel, Math.ceil(window.length / 4));
      groups = Array.from({ length: count }, () => []);
      window.forEach((value, i) => groups[i % count].push(value));
    }
    return groups.shift();
  }

  let failure: unknown;
  async function worker() {
    while (!controller.signal.aborted) {
      const group = take();
      if (!group) return;
      try {
        await load(group);
      } catch (error) {
        // Stop dispatching after a provider error, including a rate limit.
        // Wait for the other requests to release their native cancellation IDs.
        if (!controller.signal.aborted) {
          failure = error;
          controller.abort();
        }
        return;
      }
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  if (failure !== undefined) throw failure;
}
