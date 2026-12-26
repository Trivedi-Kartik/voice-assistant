// The hosted server sleeps when idle and can take about half a minute to wake up. Signing in before that failed with
// "Something went wrong". So the wait happens here, on a harmless request: the sign-in itself is sent once, and a sign-up
// can never be sent twice.
export async function waitForServer(origin: string, { totalMs = 60_000, tryMs = 40_000, pauseMs = 1500 } = {}): Promise<void> {
  const until = Date.now() + totalMs;
  let answered = false;
  do {
    try {
      const res = await fetch(`${origin}/ready`, { signal: AbortSignal.timeout(Math.max(1, Math.min(tryMs, until - Date.now()))) });
      await res.arrayBuffer();
      if (res.status < 500) return; // also an older server that has no /ready
      answered = true;
    } catch {
      // Not reachable this time. An earlier answer still counts: the last try may have had only milliseconds.
    }
    await new Promise((r) => setTimeout(r, pauseMs));
  } while (Date.now() < until);
  // Awake but part of it is unwell: the sign-in may still work, and gives the real error if not.
  if (!answered) throw new Error("server_unreachable");
}
