import 'dotenv/config';
import { reindexAllProductsToMeilisearch } from '../services/meilisearch';
import { closeDbPool } from '../db/client';

async function main() {
  console.log('[search:reindex] Starting full PostgreSQL -> Meilisearch reindex...');
  const result = await reindexAllProductsToMeilisearch();
  if (result.skipped) {
    console.warn('[search:reindex] MEILI_HOST is not configured. Skipping Meilisearch reindex.');
  } else {
    console.log(`[search:reindex] Indexed ${result.indexed} active products into Meilisearch.`);
  }
  await closeDbPool();
}

main().catch((err) => {
  console.error('[search:reindex] Failed:', err);
  process.exit(1);
});
