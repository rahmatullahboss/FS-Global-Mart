import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { getDb } from '../db/client';
import { adminUsers, customers, sessions } from '../db/schema';
import { getEnv } from '../config/env';
import { AppError } from './errorHandler';
import {
  type AdminPermission,
  type AdminRole,
  hasAnyPermission,
  resolveEffectivePermissions,
} from '../../src/shared/permissions';

export const CUSTOMER_COOKIE = 'fsg_cust_sid';
export const ADMIN_COOKIE = 'fsg_adm_sid';

export type { AdminPermission, AdminRole };

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: AdminRole;
  isActive: boolean;
  useCustomPermissions: boolean;
  permissions: AdminPermission[];
  sessionHash: string;
}

export interface AuthenticatedCustomer {
  id: string;
  phone: string;
  name: string;
  sessionHash: string;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthenticatedAdmin;
      customer?: AuthenticatedCustomer;
    }
  }
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashPassword(input: string, existingSalt?: string): string {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(input, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(input: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(input, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        result[k] = decodeURIComponent(v);
      } catch {
        result[k] = v;
      }
    }
  }
  return result;
}

export function extractBearerOrCookieToken(req: Request, cookieName: string): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const val = authHeader.slice(7).trim();
    if (val) return val;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[cookieName] || null;
}

export function setSessionCookie(
  res: Response,
  cookieName: string,
  val: string,
  maxAgeMs: number
): void {
  const env = getEnv();
  res.cookie(cookieName, val, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response, cookieName: string): void {
  const env = getEnv();
  res.clearCookie(cookieName, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}

export async function createSession(params: {
  kind: 'customer' | 'admin';
  subjectId: string;
  role?: string;
  phone?: string;
  ttlMs?: number;
}): Promise<{ rawToken: string; tokenHash: string; expiresAt: Date }> {
  const raw = generateSessionToken();
  const h = hashToken(raw);
  const ttlMs =
    params.ttlMs ?? (params.kind === 'admin' ? 24 * 60 * 60 * 1000 : 14 * 24 * 60 * 60 * 1000);
  const expiresAt = new Date(Date.now() + ttlMs);

  const db = getDb();
  await db.insert(sessions).values({
    tokenHash: h,
    kind: params.kind,
    subjectId: params.subjectId,
    role: params.role ?? null,
    phone: params.phone ?? null,
    expiresAt,
  });

  return { rawToken: raw, tokenHash: h, expiresAt };
}

export async function revokeSession(raw: string | null): Promise<void> {
  if (!raw) return;
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(raw)));
}

export async function resolveAdminFromRequest(req: Request): Promise<AuthenticatedAdmin | null> {
  const raw = extractBearerOrCookieToken(req, ADMIN_COOKIE);
  if (!raw) return null;
  const h = hashToken(raw);
  const db = getDb();

  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, h),
        eq(sessions.kind, 'admin'),
        gt(sessions.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!session) return null;

  const [admin] = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.id, session.subjectId))
    .limit(1);

  if (!admin || !admin.isActive) return null;

  const permissions = resolveEffectivePermissions(
    admin.role,
    admin.useCustomPermissions,
    admin.permissions
  );

  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    phone: admin.phone ?? null,
    role: admin.role as AdminRole,
    isActive: admin.isActive,
    useCustomPermissions: admin.useCustomPermissions,
    permissions,
    sessionHash: h,
  };
}

export async function resolveCustomerFromRequest(
  req: Request
): Promise<AuthenticatedCustomer | null> {
  const raw = extractBearerOrCookieToken(req, CUSTOMER_COOKIE);
  if (!raw) return null;
  const h = hashToken(raw);
  const db = getDb();

  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, h),
        eq(sessions.kind, 'customer'),
        gt(sessions.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!session) return null;

  const [cust] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, session.subjectId))
    .limit(1);

  if (!cust) return null;

  return {
    id: cust.id,
    phone: cust.phone ?? '',
    name: cust.name,
    sessionHash: h,
  };
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  resolveAdminFromRequest(req)
    .then((admin) => {
      if (!admin) {
        return next(new AppError(401, 'ADMIN_UNAUTHORIZED', 'Admin authentication is required.'));
      }
      req.admin = admin;
      return next();
    })
    .catch(next);
}

export function requireAdminRole(allowedRoles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.admin) {
      return next(new AppError(401, 'ADMIN_UNAUTHORIZED', 'Admin authentication is required.'));
    }
    if (!allowedRoles.includes(req.admin.role)) {
      return next(
        new AppError(
          403,
          'ADMIN_FORBIDDEN',
          `This action requires one of the following roles: ${allowedRoles.join(', ')}.`
        )
      );
    }
    return next();
  };
}

export function requireAdminPermission(
  required: AdminPermission | readonly AdminPermission[]
) {
  const list = Array.isArray(required) ? required : [required];
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.admin) {
      return next(new AppError(401, 'ADMIN_UNAUTHORIZED', 'Admin authentication is required.'));
    }
    if (req.admin.role === 'owner' || hasAnyPermission(req.admin.permissions, list)) {
      return next();
    }
    return next(
      new AppError(
        403,
        'ADMIN_FORBIDDEN',
        `Missing required permission: ${list.join(' or ')}.`,
        { requiredPermissions: list }
      )
    );
  };
}

export function requireCustomer(req: Request, _res: Response, next: NextFunction): void {
  resolveCustomerFromRequest(req)
    .then((customer) => {
      if (!customer) {
        return next(new AppError(401, 'CUSTOMER_UNAUTHORIZED', 'Customer sign-in is required.'));
      }
      req.customer = customer;
      return next();
    })
    .catch(next);
}
