/** Recent server errors, for the admin Health page (kept in memory, newest first). */
export const recentFailures: { at: string; path: string; message: string }[] = [];

export function noteFailure(path: string, message: string) {
  recentFailures.unshift({ at: new Date().toISOString(), path, message: message.slice(0, 300) });
  recentFailures.length = Math.min(recentFailures.length, 50);
}
