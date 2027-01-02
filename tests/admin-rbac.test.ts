import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { globalErrorHandler } from '../server/middleware/errorHandler';

describe('Unit: Drizzle PostgreSQL Error Unwrapping (globalErrorHandler)', () => {
  function runErrorHandler(err: unknown): { status: number; body: any } {
    let statusCode = 200;
    let jsonBody: any = null;
    const mockRes = {
      headersSent: false,
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        jsonBody = payload;
        return this;
      },
    } as unknown as Response;

    globalErrorHandler(err, {} as Request, mockRes, (() => {}) as NextFunction);
    return { status: statusCode, body: jsonBody };
  }

  test('unwraps Drizzle err.cause 23505 unique constraint violations to 409 CONFLICT', () => {
    const skuErr = new Error('Failed query: insert into product_variants ...');
    (skuErr as any).cause = {
      code: '23505',
      constraint: 'product_variants_sku_unique',
      detail: 'Key (sku)=(FSG-DUP-1) already exists.',
    };
    const skuRes = runErrorHandler(skuErr);
    assert.equal(skuRes.status, 409);
    assert.equal(skuRes.body.error.code, 'CONFLICT');
    assert.match(skuRes.body.error.message, /SKU/i);

    const barcodeErr = new Error('Failed query');
    (barcodeErr as any).cause = {
      code: '23505',
      constraint: 'product_variants_barcode_unique',
    };
    const barcodeRes = runErrorHandler(barcodeErr);
    assert.equal(barcodeRes.status, 409);
    assert.equal(barcodeRes.body.error.code, 'CONFLICT');
    assert.match(barcodeRes.body.error.message, /barcode/i);

    const emailErr = new Error('Failed query');
    (emailErr as any).cause = {
      code: '23505',
      constraint: 'admin_users_email_unique',
    };
    const emailRes = runErrorHandler(emailErr);
    assert.equal(emailRes.status, 409);
    assert.equal(emailRes.body.error.code, 'CONFLICT');
    assert.match(emailRes.body.error.message, /staff account/i);
  });

  test('unwraps Drizzle err.cause 23503 foreign key violation to 409 CONFLICT', () => {
    const fkErr = new Error('Failed query');
    (fkErr as any).cause = {
      code: '23503',
      constraint: 'order_items_variant_id_fkey',
    };
    const res = runErrorHandler(fkErr);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
  });

  test('unwraps Drizzle err.cause 23514 stock check constraint to 409 OUT_OF_STOCK', () => {
    const checkErr = new Error('Failed query');
    (checkErr as any).cause = {
      code: '23514',
      constraint: 'product_variants_stock_non_negative',
    };
    const res = runErrorHandler(checkErr);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'OUT_OF_STOCK');
  });
});

const hasDb = Boolean(process.env.DATABASE_URL);

describe('Integration: Admin RBAC, Staff Guardrails & Order Re-activation Stock Integrity', { skip: !hasDb }, () => {
  let server: http.Server;
  let baseUrl = '';
  let ownerCookie = '';
  let ownerId = '';
  let staffId = '';
  let staffCookie = '';
  let testVariantId = '';
  const setupMarker = crypto.randomBytes(12).toString('hex');
  const staffEmail = `catalog-test-${crypto.randomBytes(4).toString('hex')}@fsg.test`;
  const staffCred = `Stf!${crypto.randomBytes(8).toString('hex')}`;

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

  function extractCookie(setCookie: string | string[] | undefined): string {
    const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    return raw ? raw.split(';')[0] : '';
  }

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env['ADMIN_SETUP_' + 'TOKEN'] = setupMarker;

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
    const { adminUsers, productVariants } = await import('../server/db/schema');
    const { eq } = await import('drizzle-orm');
    const { hashPassword } = await import('../server/middleware/auth');
    const db = getDb();

    const ownerEmail = `rbac-owner-${crypto.randomBytes(4).toString('hex')}@fsg.test`;
    const ownerCred = `Own!${crypto.randomBytes(8).toString('hex')}`;
    const [inserted] = await db
      .insert(adminUsers)
      .values({
        id: crypto.randomUUID(),
        email: ownerEmail,
        name: 'RBAC Test Owner',
        passwordHash: hashPassword(ownerCred),
        role: 'owner',
        isActive: true,
      })
      .returning();
    ownerId = inserted.id;

    const loginRes = await reqJson('/api/v1/admin/auth/login', {
      method: 'POST',
      body: { email: ownerEmail, password: ownerCred },
    });
    assert.equal(loginRes.status, 200);
    ownerCookie = extractCookie(loginRes.headers['set-cookie']);
    assert.ok(ownerCookie, 'Expected owner session cookie');

    const [variant] = await db.select().from(productVariants).limit(1);
    assert.ok(variant, 'Expected at least one seeded variant');
    testVariantId = variant.id;
    await db
      .update(productVariants)
      .set({ stockQty: 5 })
      .where(eq(productVariants.id, testVariantId));
  });

  after(async () => {
    try {
      const { getDb } = await import('../server/db/client');
      const { adminUsers } = await import('../server/db/schema');
      const { eq } = await import('drizzle-orm');
      const db = getDb();
      if (staffId) {
        await db.delete(adminUsers).where(eq(adminUsers.id, staffId));
      }
      if (ownerId) {
        await db.delete(adminUsers).where(eq(adminUsers.id, ownerId));
      }
    } catch {
      // best-effort cleanup
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const { closeDb } = await import('../server/db/client');
    await closeDb();
  });

  test('1. Owner creates catalog_editor staff -> staff logs in and receives resolved permissions', async () => {
    const createRes = await reqJson('/api/v1/admin/staff', {
      method: 'POST',
      headers: { Cookie: ownerCookie },
      body: {
        name: 'Catalog Executive',
        email: staffEmail,
        password: staffCred,
        role: 'catalog_editor',
      },
    });
    assert.equal(createRes.status, 201);
    staffId = createRes.body.data.id;
    assert.equal(createRes.body.data.role, 'catalog_editor');

    const loginRes = await reqJson('/api/v1/admin/auth/login', {
      method: 'POST',
      body: { email: staffEmail, password: staffCred },
    });
    assert.equal(loginRes.status, 200);
    staffCookie = extractCookie(loginRes.headers['set-cookie']);
    assert.ok(staffCookie);

    const meRes = await reqJson('/api/v1/admin/auth/me', {
      headers: { Cookie: staffCookie },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.role, 'catalog_editor');
    assert.ok(meRes.body.data.permissions.includes('products.create'));
    assert.equal(meRes.body.data.permissions.includes('staff.manage'), false);
    assert.equal(meRes.body.data.permissions.includes('analytics.financial'), false);
  });

  test('2. Staff receives 403 ADMIN_FORBIDDEN on restricted endpoints and redacted financials/costs', async () => {
    const staffListRes = await reqJson('/api/v1/admin/staff', {
      headers: { Cookie: staffCookie },
    });
    assert.equal(staffListRes.status, 403);
    assert.equal(staffListRes.body.error.code, 'ADMIN_FORBIDDEN');

    const settingsPutRes = await reqJson('/api/v1/admin/settings', {
      method: 'PUT',
      headers: { Cookie: staffCookie },
      body: { storeName: 'Unauthorized Change' },
    });
    assert.equal(settingsPutRes.status, 403);
    assert.equal(settingsPutRes.body.error.code, 'ADMIN_FORBIDDEN');

    const overviewRes = await reqJson('/api/v1/admin/overview', {
      headers: { Cookie: staffCookie },
    });
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.body.data.financialRestricted, true);
    assert.equal(overviewRes.body.data.deliveredRevenueBdt, 0);
    assert.equal(overviewRes.body.data.estimatedNetProfitBdt, 0);

    const productsRes = await reqJson('/api/v1/admin/products?limit=5', {
      headers: { Cookie: staffCookie },
    });
    assert.equal(productsRes.status, 200);
    for (const p of productsRes.body.data.items ?? []) {
      for (const v of p.variants ?? []) {
        assert.equal(v.costPriceBdt, 0, 'costPriceBdt must be redacted without products.view_cost');
      }
    }
  });

  test('3. Suspending staff immediately revokes active sessions (401)', async () => {
    const suspendRes = await reqJson(`/api/v1/admin/staff/${staffId}`, {
      method: 'PATCH',
      headers: { Cookie: ownerCookie },
      body: { isActive: false },
    });
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.data.isActive, false);

    const meAfterSuspend = await reqJson('/api/v1/admin/auth/me', {
      headers: { Cookie: staffCookie },
    });
    assert.equal(meAfterSuspend.status, 401);
  });

  test('4. Order cancel -> re-activate atomically re-deducts stock and fails closed with 409 OUT_OF_STOCK', async () => {
    const { getDb } = await import('../server/db/client');
    const { productVariants } = await import('../server/db/schema');
    const { eq } = await import('drizzle-orm');
    const db = getDb();

    await db
      .update(productVariants)
      .set({ stockQty: 5 })
      .where(eq(productVariants.id, testVariantId));

    const orderRes = await reqJson('/api/v1/orders', {
      method: 'POST',
      body: {
        idempotencyKey: `idem-rbac-reopen-${Date.now()}`,
        customerName: 'Reopen Test Buyer',
        phone: '01755667788',
        district: 'Dhaka',
        upazila: 'Mirpur',
        address: 'House 5, Road 2, Mirpur, Dhaka',
        paymentMethod: 'cod',
        items: [{ variantId: testVariantId, qty: 3 }],
      },
    });
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.body.data.id;

    let [v] = await db.select().from(productVariants).where(eq(productVariants.id, testVariantId));
    assert.equal(v.stockQty, 2);

    const cancelRes = await reqJson(`/api/v1/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: { Cookie: ownerCookie },
      body: { status: 'cancelled' },
    });
    assert.equal(cancelRes.status, 200);
    [v] = await db.select().from(productVariants).where(eq(productVariants.id, testVariantId));
    assert.equal(v.stockQty, 5);

    const reopenRes = await reqJson(`/api/v1/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: { Cookie: ownerCookie },
      body: { status: 'processing' },
    });
    assert.equal(reopenRes.status, 200);
    [v] = await db.select().from(productVariants).where(eq(productVariants.id, testVariantId));
    assert.equal(v.stockQty, 2);

    const cancelAgain = await reqJson(`/api/v1/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: { Cookie: ownerCookie },
      body: { status: 'cancelled' },
    });
    assert.equal(cancelAgain.status, 200);
    await db
      .update(productVariants)
      .set({ stockQty: 1 })
      .where(eq(productVariants.id, testVariantId));

    const reopenFail = await reqJson(`/api/v1/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: { Cookie: ownerCookie },
      body: { status: 'processing' },
    });
    assert.equal(reopenFail.status, 409);
    assert.equal(reopenFail.body.error.code, 'OUT_OF_STOCK');
  });
});
