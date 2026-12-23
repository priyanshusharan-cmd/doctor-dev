/** Wait until a sleeping server answers, or give up with a message a visitor can act on. */
export async function waitForServer(isUp: () => Promise<unknown>, opts: { timeoutMs?: number; pauseMs?: number } = {}): Promise<void> {
  const { timeoutMs = 120_000, pauseMs = 3_000 } = opts;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await isUp();
      return;
    } catch {
      if (Date.now() + pauseMs > deadline) throw new Error('The scan server did not answer. Please try again in a minute.');
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  }
}
