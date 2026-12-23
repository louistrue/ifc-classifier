const GROUP_SIZE = 200;
const SLICE_MS = 30;

/**
 * Runs an asynchronous function over many items, a group at a time. Within a
 * group the calls start together, so requests they make can be combined.
 * Between groups the page gets a chance to update.
 */
export async function mapInGroups<T, R>(
  items: T[],
  run: (item: T) => Promise<R>,
  onProgress?: (done: number) => void,
): Promise<R[]> {
  const results: R[] = [];
  let sliceStart = performance.now();
  for (let i = 0; i < items.length; i += GROUP_SIZE) {
    results.push(...(await Promise.all(items.slice(i, i + GROUP_SIZE).map(run))));
    if (performance.now() - sliceStart > SLICE_MS) {
      onProgress?.(results.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
      sliceStart = performance.now();
    }
  }
  return results;
}
