import type { Pool } from 'pg';

export interface PruneMaintenanceSummary {
  rateLimitBuckets: number;
  sessions: number;
  otpChallenges: number;
  idempotencyKeys: number;
}

/**
 * Deletes expired TTL rows from operational tables so high-traffic production
 * databases (lakhs of customers) never bloat with stale rate-limit, session,
 * OTP, or idempotency records. Safe and idempotent to run on a schedule.
 */
export async function pruneExpiredOperationalRows(pool: Pool): Promise<PruneMaintenanceSummary> {
  const [rl, sess, otp, idem] = await Promise.all([
    pool.query(`DELETE FROM rate_limit_buckets WHERE reset_at < NOW() - INTERVAL '5 minutes'`),
    pool.query(`DELETE FROM sessions WHERE expires_at < NOW()`),
    pool.query(`DELETE FROM otp_challenges WHERE expires_at < NOW()`),
    pool.query(`DELETE FROM idempotency_keys WHERE expires_at < NOW()`),
  ]);

  return {
    rateLimitBuckets: rl.rowCount ?? 0,
    sessions: sess.rowCount ?? 0,
    otpChallenges: otp.rowCount ?? 0,
    idempotencyKeys: idem.rowCount ?? 0,
  };
}
