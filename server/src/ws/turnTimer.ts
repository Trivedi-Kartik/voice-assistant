// Per-turn stage timing, so a slow or silent reply can be traced to the stage that took the time (speech recognition,
// memory lookup, each model call, each tool call). The log line carries labels and milliseconds only - never user text.
export interface StageTime {
  label: string;
  ms: number;
}

export class TurnTimer {
  private readonly startedAt: number;
  private readonly done: StageTime[] = [];
  private readonly open = new Map<string, { label: string; at: number }>();
  private readonly counts = new Map<string, number>();
  private lastEnd: number;
  private seq = 0;

  constructor(private readonly now: () => number = Date.now) {
    this.startedAt = this.now();
    this.lastEnd = this.startedAt;
  }

  // Starts a stage; call the returned function when it ends. A label used more than once is numbered (llm#1, llm#2...).
  start(label: string): () => void {
    const n = (this.counts.get(label) ?? 0) + 1;
    this.counts.set(label, n);
    const key = `${label}:${this.seq++}`;
    const at = this.now();
    this.open.set(key, { label: n > 1 || this.willRepeat(label) ? `${label}#${n}` : label, at });
    return () => {
      const o = this.open.get(key);
      if (!o) return;
      this.open.delete(key);
      const end = this.now();
      this.done.push({ label: o.label, ms: end - o.at });
      this.lastEnd = Math.max(this.lastEnd, end);
    };
  }

  // Labels that are expected to repeat in a turn are numbered from the first call so the log reads llm#1, llm#2, ...
  private willRepeat(label: string): boolean {
    return label === "llm";
  }

  stages(): StageTime[] {
    return [...this.done];
  }

  totalMs(): number {
    return this.lastEnd - this.startedAt;
  }

  // Stages that started and never ended: a stuck stage shows here.
  running(): StageTime[] {
    const t = this.now();
    return [...this.open.values()].map((o) => ({ label: o.label, ms: t - o.at }));
  }

  format(): string {
    const parts = this.done.map((s) => `${s.label}=${s.ms}ms`);
    const running = this.running();
    if (running.length) parts.push(`running: ${running.map((s) => `${s.label}=${s.ms}ms`).join(",")}`);
    parts.push(`total=${running.length ? this.now() - this.startedAt : this.totalMs()}ms`);
    return parts.join(" ");
  }
}
