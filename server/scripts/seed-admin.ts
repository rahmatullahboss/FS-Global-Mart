import 'dotenv/config';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb, closeDbPool } from '../db/client';
import { adminUsers } from '../db/schema';
import { hashPassword } from '../middleware/auth';

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const name = (process.env.SEED_ADMIN_NAME ?? 'Super Admin').trim();
  const pass = (process.env.SEED_ADMIN_PASSWORD ?? '').trim();

  if (!email || pass.length < 10) {
    console.error(
      'Usage: SEED_ADMIN_EMAIL=admin@fsglobalmart.com SEED_ADMIN_PASSWORD=<min-10-chars> npm run admin:seed'
    );
    process.exit(1);
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.email, email))
    .limit(1);

  if (existing) {
    console.log(`[admin:seed] Admin ${email} already exists (id=${existing.id}).`);
  } else {
    const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await db.insert(adminUsers).values({
      id,
      email,
      name,
      role: 'owner',
      passwordHash: hashPassword(pass),
    });
    console.log(`[admin:seed] Created owner ${email} (id=${id}).`);
  }
  await closeDbPool();
}

main().catch((err) => {
  console.error('[admin:seed] Failed:', err);
  process.exit(1);
});
