/** A node that has not answered by now (ms) is not going to, as when the connection is gone. */
const ANSWER_MS = 3000;

/**
 * What `call` comes to, or an error when no answer comes. Once `given` is aborted nobody waits
 * for the answer any more, and the time is not counted further.
 */
export async function answered<T>(call: Promise<T>, given?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const forget = () => clearTimeout(timer);
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('応答がありません')), ANSWER_MS);
  });
  given?.addEventListener('abort', forget, { once: true });
  try {
    return await Promise.race([call, silence]);
  } finally {
    forget();
    given?.removeEventListener('abort', forget);
  }
}
