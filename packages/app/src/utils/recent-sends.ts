/**
 * Remembers what was just sent to an agent, per key (a workspace), so a second press of the same
 * button doesn't send it twice. A send counts as recent for `windowMs`, and for as long after as
 * its `holds` says, such as while the agent's turn that took it still runs.
 */
export interface RecentSends {
  isRecent: (key: string, now?: number) => boolean;
  mark: (key: string, holds?: () => boolean, now?: number) => void;
  /** The send failed: the next press may send again. */
  forget: (key: string) => void;
  clear: () => void;
}

export function createRecentSends(windowMs: number): RecentSends {
  const sent = new Map<string, { at: number; holds?: () => boolean }>();
  return {
    isRecent(key, now = Date.now()) {
      const entry = sent.get(key);
      if (!entry) return false;
      if (now - entry.at < windowMs || entry.holds?.() === true) return true;
      sent.delete(key);
      return false;
    },
    mark(key, holds, now = Date.now()) {
      sent.set(key, { at: now, holds });
    },
    forget(key) {
      sent.delete(key);
    },
    clear() {
      sent.clear();
    },
  };
}
