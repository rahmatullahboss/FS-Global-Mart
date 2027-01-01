import { eq, sql } from 'drizzle-orm';
import { getDb, type Database } from '../db/client';
import { fraudBlocklist, orders } from '../db/schema';
import { assessCodRisk } from '../../src/shared/bd';
import type { RiskAssessment, StoreSettings } from '../../src/shared/types';

export async function evaluateCustomerRisk(params: {
  phoneLocal: string;
  orderTotalBdt: number;
  settings: StoreSettings;
  db?: Database;
}): Promise<RiskAssessment> {
  const db = params.db ?? getDb();

  const [historyRow] = await db
    .select({
      delivered: sql<number>`count(*) filter (where ${orders.status} in ('delivered', 'partial_delivered'))::int`,
      returned: sql<number>`count(*) filter (where ${orders.status} = 'returned')::int`,
      cancelled: sql<number>`count(*) filter (where ${orders.status} = 'cancelled')::int`,
    })
    .from(orders)
    .where(eq(orders.phone, params.phoneLocal));

  const [blockEntry] = await db
    .select()
    .from(fraudBlocklist)
    .where(eq(fraudBlocklist.phoneLocal, params.phoneLocal))
    .limit(1);

  return assessCodRisk({
    phoneLocal: params.phoneLocal,
    pastDeliveredCount: historyRow?.delivered ?? 0,
    pastReturnedCount: historyRow?.returned ?? 0,
    pastCancelledCount: historyRow?.cancelled ?? 0,
    orderTotalBdt: params.orderTotalBdt,
    settings: params.settings,
    blocklistEntry: blockEntry
      ? {
          level: blockEntry.level === 'blocked' ? 'blocked' : 'high',
          reason: blockEntry.reason,
        }
      : null,
  });
}
