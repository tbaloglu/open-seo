import { AppError } from "@/server/lib/errors";
import { Ga4ReportError } from "@/server/lib/ga4Errors";
import {
  GscApiError,
  GscNotConnectedError,
  GscTokenError,
} from "@/server/lib/gscErrors";

/** A source Google says is switched off for this deployment. */
export class ArchiveSourceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveSourceUnavailableError";
  }
}

/** Reasons Search Console gives on a 403 that are quota, not access. */
const GSC_RATE_LIMIT_REASONS = [
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "quotaExceeded",
  "dailyLimitExceeded",
];

/**
 * Failures a retry cannot fix: a revoked grant, a lost property, a source
 * that is not connected or whose API is switched off. Quota, rate limits,
 * timeouts and outages are worth retrying.
 */
export function isPermanentArchiveError(error: unknown): boolean {
  if (
    error instanceof GscTokenError ||
    error instanceof GscNotConnectedError ||
    error instanceof ArchiveSourceUnavailableError ||
    error instanceof AppError
  ) {
    return true;
  }
  if (error instanceof GscApiError) {
    if (error.apiDisabled) return true;
    if (
      error.status === 403 &&
      GSC_RATE_LIMIT_REASONS.some((reason) => error.body?.includes(reason))
    ) {
      return false;
    }
    return [400, 401, 403, 404].includes(error.status);
  }
  if (error instanceof Ga4ReportError) {
    return (
      error.code !== "ga4_quota_exhausted" &&
      error.code !== "ga4_upstream_unavailable"
    );
  }
  return false;
}
