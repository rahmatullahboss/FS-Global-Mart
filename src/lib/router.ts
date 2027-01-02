import { useCallback, useEffect, useState } from 'react';

export type AppRoute =
  | { name: 'home' }
  | { name: 'categories' }
  | { name: 'shop'; categorySlug?: string; subcategorySlug?: string; query?: string }
  | { name: 'product'; slug: string }
  | { name: 'cart' }
  | { name: 'checkout' }
  | { name: 'wishlist' }
  | { name: 'account'; tab: 'profile' | 'orders' | 'addresses' | 'support' }
  | { name: 'track'; orderNo?: string }
  | { name: 'funnel'; slug: string }
  | { name: 'about' }
  | { name: 'contact' }
  | { name: 'shipping' }
  | { name: 'policy'; type: 'privacy' | 'refund' | 'terms' }
  | { name: 'admin' }
  | { name: 'docs' }
  | { name: 'not_found'; pathname: string };

export function parseRoute(pathname: string, search: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const q = params.get('q') ?? undefined;
  const sub = params.get('sub') ?? undefined;
  const orderNo = params.get('orderNo') ?? params.get('order') ?? undefined;

  if (clean === '/') return { name: 'home' };
  if (clean === '/categories') return { name: 'categories' };
  if (clean === '/products') return { name: 'shop', query: q, subcategorySlug: sub };
  if (clean.startsWith('/shop/')) {
    const slug = decodeURIComponent(clean.slice('/shop/'.length));
    return { name: 'shop', categorySlug: slug, subcategorySlug: sub, query: q };
  }
  if (clean.startsWith('/product/')) {
    return { name: 'product', slug: decodeURIComponent(clean.slice('/product/'.length)) };
  }
  if (clean === '/cart') return { name: 'cart' };
  if (clean === '/checkout') return { name: 'checkout' };
  if (clean === '/wishlist') return { name: 'wishlist' };
  if (clean === '/account') return { name: 'account', tab: 'profile' };
  if (clean === '/account/orders') return { name: 'account', tab: 'orders' };
  if (clean === '/account/addresses') return { name: 'account', tab: 'addresses' };
  if (clean === '/account/support') return { name: 'account', tab: 'support' };
  if (clean === '/track') return { name: 'track', orderNo: orderNo?.trim() || undefined };
  if (clean.startsWith('/lp/')) {
    return { name: 'funnel', slug: decodeURIComponent(clean.slice('/lp/'.length)) };
  }
  if (clean === '/about') return { name: 'about' };
  if (clean === '/contact') return { name: 'contact' };
  if (clean === '/delivery-info' || clean === '/custom-and-shipping-charge') return { name: 'shipping' };
  if (clean === '/privacy-policy') return { name: 'policy', type: 'privacy' };
  if (clean === '/return-refund-policy') return { name: 'policy', type: 'refund' };
  if (clean === '/terms-conditions') return { name: 'policy', type: 'terms' };
  if (clean === '/admin') return { name: 'admin' };
  if (clean === '/docs') return { name: 'docs' };

  return { name: 'not_found', pathname: clean };
}

export function useAppRouter() {
  const [location, setLocation] = useState<{ pathname: string; search: string }>(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    search: typeof window !== 'undefined' ? window.location.search : '',
  }));

  useEffect(() => {
    const onPop = () => {
      setLocation({ pathname: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string, opts?: { replace?: boolean }) => {
    if (typeof window === 'undefined') return;
    const url = new URL(to, window.location.origin);
    if (opts?.replace) {
      window.history.replaceState({}, '', url.pathname + url.search);
    } else {
      window.history.pushState({}, '', url.pathname + url.search);
    }
    setLocation({ pathname: url.pathname, search: url.search });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  return {
    route: parseRoute(location.pathname, location.search),
    pathname: location.pathname,
    search: location.search,
    navigate,
  };
}
