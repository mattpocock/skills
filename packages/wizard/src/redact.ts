export const MASK = "***";

/**
 * Replaces every secret value in a stream with `***`, holding back just enough
 * of the tail that a secret split across two chunks is still caught.
 */
export class Redactor {
  private readonly secrets: string[];
  private readonly hold: number;
  private buffer = "";

  constructor(secrets: Iterable<string>) {
    this.secrets = [...new Set(secrets)]
      .filter((s) => s.length > 0)
      .sort((a, b) => b.length - a.length);
    this.hold = Math.max(0, ...this.secrets.map((s) => s.length - 1));
  }

  push(chunk: string): string {
    this.buffer = redact(this.buffer + chunk, this.secrets);
    const safe = this.buffer.length - this.hold;
    if (safe <= 0) return "";
    const out = this.buffer.slice(0, safe);
    this.buffer = this.buffer.slice(safe);
    return out;
  }

  flush(): string {
    const out = redact(this.buffer, this.secrets);
    this.buffer = "";
    return out;
  }
}

export function redact(text: string, secrets: Iterable<string>): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length > 0) out = out.split(secret).join(MASK);
  }
  return out;
}
