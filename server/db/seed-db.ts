import { getDb } from './client';
import {
  brands,
  categories,
  comboTiers,
  coupons,
  heroSlides,
  productMedia,
  productReviews,
  products,
  productVariants,
  storeSettings,
  subcategories,
  videoReels,
} from './schema';
import {
  SEED_CATEGORIES as INITIAL_CATEGORIES,
  SEED_COUPONS as INITIAL_COUPONS,
  SEED_HERO_SLIDES as INITIAL_HERO_SLIDES,
  SEED_PRODUCTS as INITIAL_PRODUCTS,
  SEED_VIDEO_REELS as INITIAL_VIDEO_REELS,
} from '../seed';
import { DEFAULT_STORE_SETTINGS } from '../../src/shared/settings';

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

export async function seedDatabase(): Promise<{
  categoriesSeeded: number;
  productsSeeded: number;
  couponsSeeded: number;
}> {
  const db = getDb();

  // 1. Store settings singleton
  await db
    .insert(storeSettings)
    .values({
      id: 'default',
      config: DEFAULT_STORE_SETTINGS,
    })
    .onConflictDoNothing();

  // 2. Categories & Subcategories
  const categoryIdBySlug = new Map<string, string>();
  const subcategoryIdBySlug = new Map<string, string>();

  for (let i = 0; i < INITIAL_CATEGORIES.length; i++) {
    const cat = INITIAL_CATEGORIES[i];
    const catId = `cat-${cat.slug}`;
    categoryIdBySlug.set(cat.slug, catId);

    await db
      .insert(categories)
      .values({
        id: catId,
        slug: cat.slug,
        nameEn: cat.nameEn,
        nameBn: cat.nameBn,
        iconKey: cat.iconKey,
        sortOrder: i,
      })
      .onConflictDoNothing();

    for (let j = 0; j < cat.subCategories.length; j++) {
      const sub = cat.subCategories[j];
      const subId = `sub-${sub.slug}`;
      subcategoryIdBySlug.set(sub.slug, subId);

      await db
        .insert(subcategories)
        .values({
          id: subId,
          categoryId: catId,
          slug: sub.slug,
          nameEn: sub.nameEn,
          nameBn: sub.nameBn,
          imageUrl: sub.imageUrl ?? null,
          visualPreset: sub.visualPreset,
          sortOrder: j,
        })
        .onConflictDoNothing();
    }
  }

  // 3. Brands & Products + Variants + Media + Combo Tiers + Reviews
  // Only seed curated demo products that have real studio photography (no imageless dummy placeholders)
  const curatedProducts = INITIAL_PRODUCTS.filter((p) => Boolean(p.imageUrl));
  const brandIdBySlug = new Map<string, string>();

  for (const prod of curatedProducts) {
    const brandSlug = slugify(prod.brand);
    let brandId = brandIdBySlug.get(brandSlug);
    if (!brandId) {
      brandId = `brand-${brandSlug}`;
      brandIdBySlug.set(brandSlug, brandId);
      await db
        .insert(brands)
        .values({
          id: brandId,
          slug: brandSlug,
          name: prod.brand,
        })
        .onConflictDoNothing();
    }

    const catId = categoryIdBySlug.get(prod.categorySlug) ?? `cat-${INITIAL_CATEGORIES[0].slug}`;
    const subId = prod.subcategorySlug ? subcategoryIdBySlug.get(prod.subcategorySlug) ?? null : null;

    await db
      .insert(products)
      .values({
        id: prod.id,
        slug: prod.slug,
        titleEn: prod.titleEn,
        titleBn: prod.titleBn,
        categoryId: catId,
        subcategoryId: subId,
        brandId,
        brandName: prod.brand,
        imageUrl: prod.imageUrl ?? null,
        visualPreset: prod.visualPreset,
        priceBdt: prod.priceBdt,
        compareAtBdt: prod.compareAtBdt ?? null,
        ratingAvg: String(prod.ratingAvg ?? 4.8),
        reviewCount: prod.reviewCount ?? prod.reviews?.length ?? 0,
        soldCount: prod.soldCount ?? 0,
        repurchasePct: prod.repurchasePct ?? 82,
        originTag: prod.originTag,
        leadTimeDays: prod.leadTimeDays,
        availability: prod.availability,
        status: 'active',
        isPremiumSeller: Boolean(prod.isPremiumSeller),
        isNew: Boolean(prod.isNew),
        freeDelivery: Boolean(prod.freeDelivery),
        flashSale: Boolean(prod.flashSale),
        descriptionEn: prod.descriptionEn,
        descriptionBn: prod.descriptionBn,
        banglishTokens: prod.banglishTokens ?? [],
        sizeChart: prod.sizeChart ?? null,
        specs: prod.specs ?? {},
        seller: prod.seller ?? null,
      })
      .onConflictDoNothing();

    for (const v of prod.variants) {
      await db
        .insert(productVariants)
        .values({
          id: v.id,
          productId: prod.id,
          sku: v.sku,
          label: v.label,
          size: v.size ?? null,
          color: v.color ?? null,
          priceBdt: v.priceBdt,
          compareAtBdt: v.compareAtBdt ?? null,
          costPriceBdt: v.costPriceBdt,
          stockQty: v.stockQty,
          weightGrams: v.weightGrams,
        })
        .onConflictDoNothing();
    }

    if (prod.imageUrl) {
      await db
        .insert(productMedia)
        .values({
          id: `media-${prod.id}-0`,
          productId: prod.id,
          url: prod.imageUrl,
          thumbUrl: prod.imageUrl,
          altText: prod.titleEn,
          sortOrder: 0,
          isPrimary: true,
        })
        .onConflictDoNothing();
    }

    for (const tier of prod.comboTiers ?? []) {
      await db
        .insert(comboTiers)
        .values({
          id: `${prod.id}-${tier.id}`,
          productId: prod.id,
          qty: tier.qty,
          titleEn: tier.titleEn,
          titleBn: tier.titleBn,
          discountBdt: tier.discountBdt,
          freeDelivery: Boolean(tier.freeDelivery),
        })
        .onConflictDoNothing();
    }

    for (const rev of prod.reviews ?? []) {
      await db
        .insert(productReviews)
        .values({
          id: rev.id,
          productId: prod.id,
          authorName: rev.authorName,
          rating: Math.max(1, Math.min(5, Math.round(rev.rating))),
          comment: rev.comment,
          verifiedPurchase: rev.verifiedPurchase,
          createdAt: rev.createdAt ? new Date(rev.createdAt) : new Date(),
        })
        .onConflictDoNothing();
    }
  }

  // 4. Hero slides
  for (let i = 0; i < INITIAL_HERO_SLIDES.length; i++) {
    const slide = INITIAL_HERO_SLIDES[i];
    await db
      .insert(heroSlides)
      .values({
        id: slide.id,
        eyebrowEn: slide.eyebrowEn,
        eyebrowBn: slide.eyebrowBn,
        titleEn: slide.titleEn,
        titleBn: slide.titleBn,
        subtitleEn: slide.subtitleEn,
        subtitleBn: slide.subtitleBn,
        ctaLabelEn: slide.ctaLabelEn,
        ctaLabelBn: slide.ctaLabelBn,
        ctaPath: slide.ctaPath,
        secondaryLabelEn: slide.secondaryLabelEn,
        secondaryLabelBn: slide.secondaryLabelBn,
        secondaryPath: slide.secondaryPath,
        imageUrl: slide.imageUrl ?? null,
        bgTone: slide.bgTone,
        sortOrder: i,
        active: true,
      })
      .onConflictDoNothing();
  }

  // 5. Video reels
  for (let i = 0; i < INITIAL_VIDEO_REELS.length; i++) {
    const reel = INITIAL_VIDEO_REELS[i];
    await db
      .insert(videoReels)
      .values({
        id: reel.id,
        title: reel.title,
        date: reel.date,
        duration: reel.duration,
        viewsLabel: reel.viewsLabel,
        categoryName: reel.categoryName,
        productSlug: reel.productSlug,
        visualPreset: reel.visualPreset,
        imageUrl: reel.imageUrl ?? null,
        summary: reel.summary,
        sortOrder: i,
      })
      .onConflictDoNothing();
  }

  // 6. Coupons
  for (const c of INITIAL_COUPONS) {
    await db
      .insert(coupons)
      .values({
        code: c.code.toUpperCase(),
        discountBdt: c.discountBdt,
        minSubtotalBdt: c.minSubtotalBdt,
        label: c.label,
        active: c.active,
      })
      .onConflictDoNothing();
  }

  return {
    categoriesSeeded: INITIAL_CATEGORIES.length,
    productsSeeded: curatedProducts.length,
    couponsSeeded: INITIAL_COUPONS.length,
  };
}

export const seedDatabaseIfEmpty = seedDatabase;
