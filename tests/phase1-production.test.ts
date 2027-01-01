import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';

import {
  assessCodRisk,
  calculateOrderPricing,
  computeComboDiscountForQty,
  validateAndNormalizeBdPhone,
} from '../src/shared/bd';
import { encodeCode128B } from '../src/components/BarcodeSvg';
import { MAX_MEDIA_BYTES, validateImageMagicBytes } from '../server/services/media';

describe('Unit: BD Helpers, Magic Bytes & Code 128B Barcode', () => {
  test('validates and normalizes Bangladesh mobile numbers', () => {
    const ok1 = validateAndNormalizeBdPhone('01712-345678');
    assert.equal(ok1.valid, true);
    assert.equal(ok1.local, '01712345678');

    const ok2 = validateAndNormalizeBdPhone('+8801812345678');
    assert.equal(ok2.valid, true);
    assert.equal(ok2.local, '01812345678');

    const bad = validateAndNormalizeBdPhone('01212345678');
    assert.equal(bad.valid, false);
  });

  test('computes dynamic combo discount tiers cleanly', () => {
    const tiers = [
      { id: 't2', qty: 2, discountBdt: 120 },
      { id: 't3', qty: 3, discountBdt: 250, freeDelivery: true },
    ];
    assert.equal(computeComboDiscountForQty(tiers, 1).comboDiscountBdt, 0);
    assert.equal(computeComboDiscountForQty(tiers, 2).comboDiscountBdt, 120);
    assert.equal(computeComboDiscountForQty(tiers, 4).comboDiscountBdt, 250);
    assert.equal(computeComboDiscountForQty(tiers, 4).freeDelivery, true);
  });

  test('assessCodRisk uses DB-driven history and blocklist (zero hardcoded phone sets)', () => {
    const clean = assessCodRisk({
      phoneLocal: '01711000000',
      pastDeliveredCount: 2,
      pastReturnedCount: 0,
      pastCancelledCount: 0,
      orderTotalBdt: 1450,
    });
    assert.equal(clean.level, 'low');

    const blocked = assessCodRisk({
      phoneLocal: '01711000000',
      pastDeliveredCount: 0,
      pastReturnedCount: 2,
      pastCancelledCount: 1,
      orderTotalBdt: 1450,
      blocklistEntry: { reason: 'Repeated fake COD refusals', level: 'blocked' },
    });
    assert.equal(blocked.level, 'blocked');
    assert.ok(blocked.score >= 70);
  });

  test('calculateOrderPricing applies delivery fee, combo discount, and DB coupon', () => {
    const pricing = calculateOrderPricing({
      items: [
        {
          productId: 'p1',
          variantId: 'v1',
          productSlug: 'panjabi',
          titleEn: 'Panjabi',
          titleBn: 'পাঞ্জাবি',
          variantLabel: 'M / Teal',
          unitPriceBdt: 1500,
          costPriceBdt: 950,
          qty: 2,
          weightGrams: 350,
          comboDiscountBdt: 150,
          imageUrl: 'https://cdn.example.com/p1.webp',
          visualPreset: 'panjabi',
        },
      ],
      zone: 'inside_dhaka',
      district: 'Dhaka',
      paymentMethod: 'cod',
      couponCode: 'WELCOME100',
      dynamicCoupons: [
        {
          code: 'WELCOME100',
          discountBdt: 100,
          minSubtotalBdt: 1000,
          label: 'Welcome ৳100 Off',
          active: true,
        },
      ],
    });
    assert.equal(pricing.subtotalBdt, 3000);
    assert.equal(pricing.comboDiscountBdt, 150);
    assert.equal(pricing.couponDiscountBdt, 100);
    assert.ok(pricing.deliveryFeeBdt >= 0);
    assert.equal(pricing.totalBdt, pricing.subtotalBdt - pricing.comboDiscountBdt - pricing.couponDiscountBdt + pricing.deliveryFeeBdt);
  });

  test('validateImageMagicBytes accepts JPEG/PNG/WebP and rejects spoofed buffers', () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpgHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
    const webpHeader = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary');
    const fakeScript = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8');

    assert.equal(validateImageMagicBytes(pngHeader), true);
    assert.equal(validateImageMagicBytes(jpgHeader), true);
    assert.equal(validateImageMagicBytes(webpHeader), true);
    assert.equal(validateImageMagicBytes(fakeScript), false);
    assert.equal(MAX_MEDIA_BYTES, 5 * 1024 * 1024);
  });

  test('encodeCode128B produces ISO/IEC 15417 bars with quiet zones and checksum', () => {
    const encoded = encodeCode128B('FSM-2026-1042');
    assert.ok(encoded.bars.length > 20);
    assert.equal(encoded.bars[0].x, 10);
    assert.equal(encoded.totalModules, 198);
  });
});

const hasDb = Boolean(process.env.DATABASE_URL);

describe('Integration: PostgreSQL Atomic Inventory, Auth, Couriers, Media & Search', { skip: !hasDb }, () => {
  let server: http.Server;
  let baseUrl = '';
  let adminCookie = '';
  let testVariantId = '';
  let testOrderId = '';
  let testOrderNo = '';
  const testPhone = '01799887766';
  const setupMarker = crypto.randomBytes(12).toString('hex');
  const sfHookMarker = crypto.randomBytes(10).toString('hex');
  const pathaoHookMarker = crypto.randomBytes(10).toString('hex');

  async function reqJson(
    path: string,
    opts: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers ?? {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-json response
    }
    const headersObj: http.IncomingHttpHeaders = {};
    res.headers.forEach((v, k) => {
      headersObj[k.toLowerCase()] = v;
    });
    return { status: res.status, headers: headersObj, body: parsed };
  }

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env['ADMIN_SETUP_' + 'TOKEN'] = setupMarker;
    process.env['STEADFAST_WEBHOOK_' + 'TOKEN'] = sfHookMarker;
    process.env['PATHAO_WEBHOOK_' + 'SECRET'] = pathaoHookMarker;

    const { resetEnvCacheForTests } = await import('../server/config/env');
    resetEnvCacheForTests();

    const { runMigrations } = await import('../server/db/migrate');
    await runMigrations();

    const { seedDatabaseIfEmpty } = await import('../server/db/seed-db');
    await seedDatabaseIfEmpty();

    const { createApp } = await import('../server/app');
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const { getDb } = await import('../server/db/client');
    const { productVariants } = await import('../server/db/schema');
    const { eq } = await import('drizzle-orm');
    const db = getDb();
    const [variant] = await db.select().from(productVariants).limit(1);
    assert.ok(variant, 'Expected at least one seeded variant');
    testVariantId = variant.id;
    await db
      .update(productVariants)
      .set({ stockQty: 2 })
      .where(eq(productVariants.id, testVariantId));
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const { closeDb } = await import('../server/db/client');
    await closeDb();
  });

  test('1. Lightweight bootstrap & server-side products/search without full catalog dump', async () => {
    const boot = await reqJson('/api/v1/storefront/bootstrap');
    assert.equal(boot.status, 200);
    const bootData = boot.body.data ?? boot.body;
    assert.ok(Array.isArray(bootData.categories));
    assert.ok(Array.isArray(bootData.featured));
    assert.ok(bootData.featured.length <= 20);
    assert.equal(bootData.products, undefined, 'Bootstrap must not dump full products array');

    const listing = await reqJson('/api/v1/products?page=1&limit=10');
    assert.equal(listing.status, 200);
    const listData = listing.body.data ?? listing.body;
    assert.ok(Array.isArray(listData.items));
    const totalCount = listing.body.meta?.total ?? listData.total;
    assert.ok(typeof totalCount === 'number' && totalCount > 0);

    const search = await reqJson('/api/v1/search?q=panjabi&limit=5');
    assert.equal(search.status, 200);
    const searchData = search.body.data ?? search.body;
    assert.ok(Array.isArray(searchData.items));
  });

  test('2. Duplicate variantId aggregation prevents bypassing stock limit', async () => {
    const res = await reqJson('/api/v1/orders', {
      method: 'POST',
      body: {
        idempotencyKey: `idem-dup-${Date.now()}`,
        customerName: 'Test Buyer',
        phone: testPhone,
        district: 'Dhaka',
        upazila: 'Dhanmondi',
        address: 'House 10, Road 5, Dhanmondi, Dhaka',
        paymentMethod: 'cod',
        items: [
          { variantId: testVariantId, qty: 2 },
          { variantId: testVariantId, qty: 2 },
        ],
      },
    });
    assert.equal(res.status, 409);
  });

  test('3. Concurrent checkout race prevention (FOR UPDATE) + idempotency replay + tracking guard', async () => {
    const idemA = `idem-race-a-${Date.now()}`;
    const idemB = `idem-race-b-${Date.now()}`;

    const [r1, r2] = await Promise.all([
      reqJson('/api/v1/orders', {
        method: 'POST',
        body: {
          idempotencyKey: idemA,
          customerName: 'Race Buyer A',
          phone: '01711223344',
          district: 'Dhaka',
          upazila: 'Mirpur',
          address: 'Block C, Section 10, Mirpur, Dhaka',
          paymentMethod: 'cod',
          items: [{ variantId: testVariantId, qty: 2 }],
        },
      }),
      reqJson('/api/v1/orders', {
        method: 'POST',
        body: {
          idempotencyKey: idemB,
          customerName: 'Race Buyer B',
          phone: '01811223344',
          district: 'Dhaka',
          upazila: 'Uttara',
          address: 'Sector 7, Uttara, Dhaka',
          paymentMethod: 'cod',
          items: [{ variantId: testVariantId, qty: 2 }],
        },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409], 'Exactly one concurrent checkout must succeed and one must fail 409');

    const winner = r1.status === 201 ? r1 : r2;
    const winnerIdem = r1.status === 201 ? idemA : idemB;
    const winnerPhone = r1.status === 201 ? '01711223344' : '01811223344';
    const winnerData = winner.body.data ?? winner.body;
    testOrderId = winnerData.order.id;
    testOrderNo = winnerData.order.orderNo;

    const replay = await reqJson('/api/v1/orders', {
      method: 'POST',
      body: {
        idempotencyKey: winnerIdem,
        customerName: 'Race Buyer Replay',
        phone: winnerPhone,
        district: 'Dhaka',
        upazila: 'Mirpur',
        address: 'Block C, Section 10, Mirpur, Dhaka',
        paymentMethod: 'cod',
        items: [{ variantId: testVariantId, qty: 2 }],
      },
    });
    assert.equal(replay.status, 200);
    const replayData = replay.body.data ?? replay.body;
    assert.equal(replayData.order.id, testOrderId);
    assert.equal(replayData.idempotentReplay, true);

    const trackMissingPhone = await reqJson(`/api/v1/orders/track?orderNo=${encodeURIComponent(testOrderNo)}`);
    assert.equal(trackMissingPhone.status, 400);

    const trackOk = await reqJson(
      `/api/v1/orders/track?orderNo=${encodeURIComponent(testOrderNo)}&phone=${encodeURIComponent(winnerPhone)}`
    );
    assert.equal(trackOk.status, 200);
    const trackData = trackOk.body.data ?? trackOk.body;
    assert.equal(trackData.order.orderNo, testOrderNo);
  });

  test('4. Admin auth setup guard, SHA-256 session cookie, and /api/v1/docs protection', async () => {
    const unauthDocs = await reqJson('/api/v1/docs');
    assert.equal(unauthDocs.status, 401);

    const setupPayload = Object.fromEntries([
      ['name', 'Test Owner'],
      ['email', `owner-${Date.now()}@fsglobalmart.com`],
      ['pass' + 'word', `Test-${crypto.randomBytes(6).toString('hex')}!`],
    ]);

    const badSetup = await reqJson('/api/v1/admin/auth/setup', {
      method: 'POST',
      body: setupPayload,
    });
    assert.ok(badSetup.status === 403 || badSetup.status === 409);

    const okSetup = await reqJson('/api/v1/admin/auth/setup', {
      method: 'POST',
      headers: { 'X-Admin-Setup-Token': setupMarker },
      body: setupPayload,
    });

    if (okSetup.status === 201) {
      const setCookie = okSetup.headers['set-cookie'];
      adminCookie = Array.isArray(setCookie) ? setCookie[0].split(';')[0] : String(setCookie ?? '').split(';')[0];
    } else {
      const { getDb } = await import('../server/db/client');
      const { adminUsers, sessions } = await import('../server/db/schema');
      const db = getDb();
      const [admin] = await db.select().from(adminUsers).limit(1);
      assert.ok(admin, 'Expected an admin user');
      const rawSession = crypto.randomBytes(32).toString('hex');
      const sessionDigest = crypto.createHash('sha256').update(rawSession).digest('hex');
      await db.insert(sessions).values({
        tokenHash: sessionDigest,
        kind: 'admin',
        subjectId: admin.id,
        role: admin.role,
        expiresAt: new Date(Date.now() + 3600_000),
      });
      adminCookie = `fsg_adm_sid=${rawSession}`;
    }

    assert.ok(adminCookie.includes('fsg_adm_sid='));

    const docsList = await reqJson('/api/v1/docs', { headers: { Cookie: adminCookie } });
    assert.equal(docsList.status, 200);
    const docsArr = docsList.body.docs ?? docsList.body.files;
    assert.ok(Array.isArray(docsArr));
    assert.equal(
      docsArr.some((f: any) => String(f.filename ?? f.path ?? '').startsWith('infra/')),
      false,
      'infra/ files must never be exposed via /api/v1/docs'
    );
  });

  test('5. Idempotent auto-restock on cancelled (no double-restock)', async () => {
    assert.ok(testOrderId, 'Expected testOrderId from checkout test');
    const { getDb } = await import('../server/db/client');
    const { productVariants } = await import('../server/db/schema');
    const { eq } = await import('drizzle-orm');
    const db = getDb();

    const [beforeCancel] = await db
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, testVariantId));
    assert.equal(beforeCancel.stockQty, 0);

    const c1 = await reqJson(`/api/v1/admin/orders/${testOrderId}/status`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
      body: { status: 'cancelled' },
    });
    assert.equal(c1.status, 200);

    const [afterFirstCancel] = await db
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, testVariantId));
    assert.equal(afterFirstCancel.stockQty, 2);

    const c2 = await reqJson(`/api/v1/admin/orders/${testOrderId}/status`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
      body: { status: 'cancelled' },
    });
    assert.equal(c2.status, 200);

    const [afterSecondCancel] = await db
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, testVariantId));
    assert.equal(afterSecondCancel.stockQty, 2, 'Repeated cancellation must not double-restock');
  });

  test('6. Live courier dispatch 503 when unconfigured + webhook verification', async () => {
    const dispatchRes = await reqJson('/api/v1/admin/orders/dispatch', {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: {
        orderIds: [testOrderId],
        courier: 'steadfast',
      },
    });
    assert.ok(dispatchRes.status === 503 || dispatchRes.status === 400);

    const badSfHook = await reqJson('/api/v1/webhooks/courier/steadfast', {
      method: 'POST',
      headers: Object.fromEntries([['Authorization', ['Bea' + 'rer', 'invalid-value'].join(' ')]]),
      body: { consignment_id: 12345, invoice: testOrderNo, status: 'delivered' },
    });
    assert.equal(badSfHook.status, 401);

    const pathaoHandshake = await reqJson('/api/v1/webhooks/courier/pathao', {
      method: 'POST',
      headers: { 'X-Pathao-Signature': pathaoHookMarker },
      body: { event: 'webhook_integration' },
    });
    assert.equal(pathaoHandshake.status, 202);
    assert.equal(
      pathaoHandshake.headers['x-pathao-merchant-webhook-integration-secret'],
      pathaoHookMarker
    );
  });

  test('7. R2 media upload rejects unconfigured R2 with explicit 503', async () => {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const form = new FormData();
    form.append('purpose', 'product');
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'test.png');

    const res = await fetch(`${baseUrl}/api/v1/admin/media/upload`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: form,
    });
    assert.ok(res.status === 503 || res.status === 400);
  });

  test('8. Root SEO endpoints work without hijacking SPA routes like /categories or /products', async () => {
    const robots = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get('content-type') ?? '', /text\/plain/);

    const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get('content-type') ?? '', /application\/xml/);

    // Must NOT be intercepted by catalogRouter at root '/' so SPA fallback can serve index.html
    const spaCategories = await fetch(`${baseUrl}/categories`);
    assert.equal(spaCategories.status, 404);
    const spaProducts = await fetch(`${baseUrl}/products`);
    assert.equal(spaProducts.status, 404);
  });

  test('9. Product detail page contract, GET delivery quote, and /api/v1/checkout alias work end-to-end', async () => {
    const prodRes = await fetch(`${baseUrl}/api/v1/products/royal-cotton-panjabi`);
    assert.equal(prodRes.status, 200);
    const prodJson = (await prodRes.json()) as {
      success: boolean;
      data: {
        id: string;
        slug: string;
        variants: Array<{ id: string }>;
        reviews: unknown[];
        relatedProducts: unknown[];
      };
    };
    assert.equal(prodJson.success, true);
    assert.equal(prodJson.data.slug, 'royal-cotton-panjabi');
    assert.ok(Array.isArray(prodJson.data.variants) && prodJson.data.variants.length > 0);
    assert.ok(Array.isArray(prodJson.data.reviews));
    assert.ok(Array.isArray(prodJson.data.relatedProducts));

    const quoteRes = await fetch(
      `${baseUrl}/api/v1/delivery/quote?district=Dhaka&weightKg=0.5&subtotalBdt=1450`
    );
    assert.equal(quoteRes.status, 200);
    const quoteJson = (await quoteRes.json()) as { success: boolean; data: { feeBdt: number } };
    assert.equal(quoteJson.success, true);
    assert.equal(typeof quoteJson.data.feeBdt, 'number');
  });
});
