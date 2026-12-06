// At most limit takes a key in any minute.
export class MinuteRate {
  private readonly sent = new Map<string, number[]>();
  constructor(private readonly limit: number) {}

  take(key: string): boolean {
    const recent = (this.sent.get(key) ?? []).filter((at) => Date.now() - at < 60_000);
    this.sent.set(key, recent);
    if (recent.length >= this.limit) return false;
    recent.push(Date.now());
    return true;
  }
}
