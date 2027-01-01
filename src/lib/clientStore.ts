import type { CartItem } from '../shared/types';

const CART_KEY = 'fsgm_cart_v1';
const CLIENT_ID_KEY = 'fsgm_client_id_v1';

// Keep auth tokens strictly in JS memory so they are never persisted in localStorage.
let memoryCustomerToken: string | null = null;
let memoryAdminToken: string | null = null;

export function getClientId(): string {
  try {
    let existing = localStorage.getItem(CLIENT_ID_KEY);
    if (!existing) {
      existing = `c_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
      localStorage.setItem(CLIENT_ID_KEY, existing);
    }
    return existing;
  } catch {
    return 'guest-default';
  }
}

export function loadPersistedCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function savePersistedCart(items: CartItem[]) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(items));
  } catch {
    /* ignore storage quota errors */
  }
}

export function getAuthToken(): string | null {
  return memoryCustomerToken;
}

export function setAuthToken(token: string | null) {
  memoryCustomerToken = token;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export function setAdminToken(token: string | null) {
  memoryAdminToken = token;
}

export function apiHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-client-id': getClientId(),
    ...extra,
  };
  if (memoryCustomerToken) headers.Authorization = `Bearer ${memoryCustomerToken}`;
  return headers;
}

export function adminHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };
  if (memoryAdminToken) headers.Authorization = `Bearer ${memoryAdminToken}`;
  return headers;
}
