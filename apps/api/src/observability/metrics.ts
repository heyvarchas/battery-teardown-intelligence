export interface OperationalMetricsSnapshot {
  startedAt: string;
  uptimeSeconds: number;
  requestsTotal: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  authFailuresTotal: number;
  rateLimitedTotal: number;
  csrfBlockedTotal: number;
  averageDurationMs: number;
}

export class MetricsRegistry {
  private readonly startedAtMs = Date.now();
  private requestsTotal = 0;
  private status2xx = 0;
  private status3xx = 0;
  private status4xx = 0;
  private status5xx = 0;
  private authFailuresTotal = 0;
  private rateLimitedTotal = 0;
  private csrfBlockedTotal = 0;
  private totalDurationMs = 0;

  public recordRequest(statusCode: number, durationMs: number): void {
    this.requestsTotal += 1;
    this.totalDurationMs += Math.max(0, durationMs);
    if (statusCode >= 200 && statusCode < 300) this.status2xx += 1;
    else if (statusCode >= 300 && statusCode < 400) this.status3xx += 1;
    else if (statusCode >= 400 && statusCode < 500) this.status4xx += 1;
    else if (statusCode >= 500) this.status5xx += 1;

    if (statusCode === 401) this.authFailuresTotal += 1;
    if (statusCode === 429) this.rateLimitedTotal += 1;
  }

  public recordCsrfBlocked(): void {
    this.csrfBlockedTotal += 1;
  }

  public snapshot(): OperationalMetricsSnapshot {
    const uptimeSeconds = Math.floor((Date.now() - this.startedAtMs) / 1000);
    const averageDurationMs =
      this.requestsTotal > 0
        ? Math.round((this.totalDurationMs / this.requestsTotal) * 100) / 100
        : 0;

    return {
      startedAt: new Date(this.startedAtMs).toISOString(),
      uptimeSeconds,
      requestsTotal: this.requestsTotal,
      status2xx: this.status2xx,
      status3xx: this.status3xx,
      status4xx: this.status4xx,
      status5xx: this.status5xx,
      authFailuresTotal: this.authFailuresTotal,
      rateLimitedTotal: this.rateLimitedTotal,
      csrfBlockedTotal: this.csrfBlockedTotal,
      averageDurationMs,
    };
  }
}
