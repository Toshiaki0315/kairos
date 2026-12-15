/** What went wrong, as text the window can show: an Error's message, anything else as it prints. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
