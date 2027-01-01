import type { Product } from '../shared/types';

export interface SeoMetaOptions {
  title: string;
  description: string;
  canonicalPath?: string;
  imageUrl?: string;
  ogType?: 'website' | 'product';
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(url: string): void {
  if (typeof document === 'undefined') return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export function applySeoMeta(opts: SeoMetaOptions): void {
  if (typeof document === 'undefined') return;
  document.title = opts.title;
  upsertMeta('name', 'description', opts.description);
  upsertMeta('property', 'og:title', opts.title);
  upsertMeta('property', 'og:description', opts.description);
  upsertMeta('property', 'og:type', opts.ogType ?? 'website');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (opts.canonicalPath && origin) {
    const canonical = `${origin}${opts.canonicalPath.startsWith('/') ? '' : '/'}${opts.canonicalPath}`;
    upsertCanonical(canonical);
    upsertMeta('property', 'og:url', canonical);
  }
  if (opts.imageUrl) {
    upsertMeta('property', 'og:image', opts.imageUrl);
  }
}

const JSON_LD_SCRIPT_ID = 'fsg-product-jsonld';

export function clearProductJsonLd(): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(JSON_LD_SCRIPT_ID);
  if (existing) existing.remove();
}

export function applyProductJsonLd(product: Product): void {
  if (typeof document === 'undefined') return;
  clearProductJsonLd();

  const totalStock = product.variants.reduce((sum, v) => sum + Math.max(0, v.stockQty), 0);
  const availability =
    totalStock > 0
      ? 'https://schema.org/InStock'
      : product.availability === 'pre_order'
        ? 'https://schema.org/PreOrder'
        : 'https://schema.org/OutOfStock';

  const images =
    product.media && product.media.length > 0
      ? product.media.map((m) => m.url)
      : product.imageUrl
        ? [product.imageUrl]
        : [];

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.titleEn,
    description: product.descriptionEn,
    sku: product.variants[0]?.sku ?? product.id,
    brand: {
      '@type': 'Brand',
      name: product.brand,
    },
    image: images,
    offers: {
      '@type': 'Offer',
      url: origin ? `${origin}/product/${product.slug}` : undefined,
      priceCurrency: 'BDT',
      price: product.priceBdt,
      availability,
      itemCondition: 'https://schema.org/NewCondition',
    },
  };

  if (product.reviewCount && product.reviewCount > 0) {
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(product.ratingAvg.toFixed(1)),
      reviewCount: product.reviewCount,
    };
  }

  const script = document.createElement('script');
  script.id = JSON_LD_SCRIPT_ID;
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(schema);
  document.head.appendChild(script);
}
