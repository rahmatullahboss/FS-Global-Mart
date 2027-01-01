import { runMigrations } from './migrate';
import { seedDatabase } from './seed-db';
import { closeDb } from './client';

async function main() {
  await runMigrations();
  const result = await seedDatabase();
  console.log(
    `[db:seed] Idempotent seed complete: ${result.categoriesSeeded} categories, ${result.productsSeeded} products, ${result.couponsSeeded} coupons.`
  );
  await closeDb();
}

main().catch(async (err) => {
  console.error('[db:seed] Seed failed:', err);
  await closeDb().catch(() => {});
  process.exit(1);
});
