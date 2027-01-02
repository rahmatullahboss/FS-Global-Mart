import type { CartItem, OrderRecord, Product, StoreSettings } from '../shared/types';

declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & {
      callMethod?: (...args: unknown[]) => void;
      queue?: unknown[];
      push?: (...args: unknown[]) => void;
      loaded?: boolean;
      version?: string;
    };
    _fbq?: Window['fbq'];
    dataLayer?: Record<string, unknown>[];
    gtag?: (...args: unknown[]) => void;
  }
}

let initializedPixelId = '';
let initializedGtmId = '';
let initializedGa4Id = '';
let lastPixelPageViewPath = '';

export function initStoreAnalytics(settings: StoreSettings): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const pixelId = (settings.store.metaPixelId || '').replace(/[^\d]/g, '').trim();
  if (pixelId && pixelId !== initializedPixelId) {
    initializedPixelId = pixelId;
    if (!window.fbq) {
      const fbqFn: NonNullable<Window['fbq']> = function (...args: unknown[]) {
        if (fbqFn.callMethod) {
          fbqFn.callMethod(...args);
        } else {
          fbqFn.queue = fbqFn.queue || [];
          fbqFn.queue.push(args);
        }
      };
      fbqFn.push = fbqFn;
      fbqFn.loaded = true;
      fbqFn.version = '2.0';
      fbqFn.queue = [];
      window.fbq = fbqFn;
      if (!window._fbq) window._fbq = fbqFn;

      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(script);
    }
    window.fbq('init', pixelId);
    const currentPath = window.location.pathname + window.location.search;
    if (lastPixelPageViewPath !== currentPath) {
      lastPixelPageViewPath = currentPath;
      window.fbq('track', 'PageView');
    }
  }

  const gtmId = (settings.store.gtmId || '').trim().toUpperCase();
  if (/^GTM-[A-Z0-9]+$/.test(gtmId) && gtmId !== initializedGtmId) {
    initializedGtmId = gtmId;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
    document.head.appendChild(script);
  }

  const ga4Id = (settings.store.ga4MeasurementId || '').trim().toUpperCase();
  if (/^G-[A-Z0-9]+$/.test(ga4Id) && ga4Id !== initializedGa4Id) {
    initializedGa4Id = ga4Id;
    window.dataLayer = window.dataLayer || [];
    if (!window.gtag) {
      window.gtag = function gtag() {
        // GA4 requires pushing the Arguments object, not a plain array
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer?.push(arguments as unknown as Record<string, unknown>);
      };
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`;
    document.head.appendChild(script);
    window.gtag('js', new Date());
    window.gtag('config', ga4Id);
  }
}

export function trackPageView(path: string): void {
  if (typeof window === 'undefined') return;
  if (window.fbq && initializedPixelId && lastPixelPageViewPath !== path) {
    lastPixelPageViewPath = path;
    window.fbq('track', 'PageView');
  }
  if (window.dataLayer) {
    window.dataLayer.push({ event: 'page_view', page_path: path });
  }
}

export function trackViewContent(product: Product): void {
  if (typeof window === 'undefined') return;
  if (window.fbq && initializedPixelId) {
    window.fbq('track', 'ViewContent', {
      content_ids: [product.id],
      content_name: product.titleEn,
      content_type: 'product',
      value: product.priceBdt,
      currency: 'BDT',
    });
  }
  if (window.dataLayer) {
    window.dataLayer.push({
      event: 'view_item',
      ecommerce: {
        currency: 'BDT',
        value: product.priceBdt,
        items: [{ item_id: product.id, item_name: product.titleEn, price: product.priceBdt }],
      },
    });
  }
}

export function trackAddToCart(item: CartItem): void {
  if (typeof window === 'undefined') return;
  const value = item.unitPriceBdt * item.qty;
  if (window.fbq && initializedPixelId) {
    window.fbq('track', 'AddToCart', {
      content_ids: [item.productId],
      content_name: item.titleEn,
      content_type: 'product',
      value,
      currency: 'BDT',
    });
  }
  if (window.dataLayer) {
    window.dataLayer.push({
      event: 'add_to_cart',
      ecommerce: {
        currency: 'BDT',
        value,
        items: [
          {
            item_id: item.productId,
            item_name: item.titleEn,
            item_variant: item.variantLabel,
            price: item.unitPriceBdt,
            quantity: item.qty,
          },
        ],
      },
    });
  }
}

export function trackInitiateCheckout(items: CartItem[], totalBdt: number): void {
  if (typeof window === 'undefined' || items.length === 0) return;
  if (window.fbq && initializedPixelId) {
    window.fbq('track', 'InitiateCheckout', {
      content_ids: items.map((i) => i.productId),
      num_items: items.reduce((sum, i) => sum + i.qty, 0),
      value: totalBdt,
      currency: 'BDT',
    });
  }
  if (window.dataLayer) {
    window.dataLayer.push({
      event: 'begin_checkout',
      ecommerce: {
        currency: 'BDT',
        value: totalBdt,
        items: items.map((i) => ({
          item_id: i.productId,
          item_name: i.titleEn,
          price: i.unitPriceBdt,
          quantity: i.qty,
        })),
      },
    });
  }
}

export function trackPurchase(order: OrderRecord): void {
  if (typeof window === 'undefined') return;
  if (window.fbq && initializedPixelId) {
    window.fbq('track', 'Purchase', {
      content_ids: order.items.map((i) => i.productId),
      content_type: 'product',
      num_items: order.items.reduce((sum, i) => sum + i.qty, 0),
      value: order.totalBdt,
      currency: 'BDT',
      order_id: order.orderNo,
    });
  }
  if (window.dataLayer) {
    window.dataLayer.push({
      event: 'purchase',
      ecommerce: {
        transaction_id: order.orderNo,
        currency: 'BDT',
        value: order.totalBdt,
        shipping: order.deliveryFeeBdt,
        items: order.items.map((i) => ({
          item_id: i.productId,
          item_name: i.titleEn,
          price: i.unitPriceBdt,
          quantity: i.qty,
        })),
      },
    });
  }
}
