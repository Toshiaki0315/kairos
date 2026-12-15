/**
 * How long the answer waits for the mark that ends its output (ms). The mark is sent before the
 * answer, so it is at most a hop behind; the wait ends by itself in case it never comes.
 */
export const END_WAIT_MS = 2000;

let calls = 0;

/**
 * The answer of a call whose output comes meanwhile, given once that output is all there.
 *
 * The output and the answer come from the main process by different ways, and the answer can
 * come first: the window then took the command for ended and dropped what came after. So the
 * main process sends a mark the way the output goes, after the last of it; `call` is told the
 * token the mark will carry, and `onEnded` hears the marks.
 */
export async function afterItsOutput<T>(
  onEnded: (listener: (token: string) => void) => () => void,
  call: (token: string) => Promise<T>,
): Promise<T> {
  const token = `${Date.now()}-${++calls}`;
  let marked!: () => void;
  const mark = new Promise<void>((resolve) => {
    marked = resolve;
  });
  const unsubscribe = onEnded((ended) => {
    if (ended === token) marked();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await call(token);
    const tired = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, END_WAIT_MS);
    });
    await Promise.race([mark, tired]);
    return answer;
  } finally {
    clearTimeout(timer);
    unsubscribe();
  }
}
