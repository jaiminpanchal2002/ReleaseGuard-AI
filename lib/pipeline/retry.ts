/** Call fn once; on failure call it one more time, then rethrow (spec: one retry, then INCOMPLETE). */
export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch { return await fn(); }
}
