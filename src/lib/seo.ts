import type { Product } from './types.ts';

const SITE_ORIGIN = 'https://thingly.store';
const SITE_NAME = 'Thingly';
const DEFAULT_TITLE = 'Thingly | Aesthetic Room Decor & Ambient Lighting';
const DEFAULT_DESCRIPTION =
  'Shop curated lifestyle objects, ambient lighting, kinetic desk sculptures, and thoughtful room decor from Thingly Bangladesh.';
const DEFAULT_IMAGE = `${SITE_ORIGIN}/products/hero_starry_projector_1797063300249.jpg`;

export interface SeoMetadata {
  title: string;
  description: string;
  path: string;
  indexable?: boolean;
  image?: string;
  schema?: Record<string, unknown>;
}

function upsertMeta(selector: string, attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function absoluteImageUrl(image: string | undefined): string {
  try {
    return new URL(image || DEFAULT_IMAGE, SITE_ORIGIN).toString();
  } catch {
    return DEFAULT_IMAGE;
  }
}

export function setSeoMetadata(metadata: SeoMetadata): void {
  const title = metadata.title.trim() || DEFAULT_TITLE;
  const description = metadata.description.trim().slice(0, 300) || DEFAULT_DESCRIPTION;
  const canonical = new URL(metadata.path || '/', SITE_ORIGIN).toString();
  const image = absoluteImageUrl(metadata.image);

  document.title = title;
  upsertMeta('meta[name="description"]', 'name', 'description', description);
  upsertMeta('meta[name="robots"]', 'name', 'robots', metadata.indexable === false ? 'noindex,nofollow' : 'index,follow');
  upsertMeta('meta[property="og:site_name"]', 'property', 'og:site_name', SITE_NAME);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);
  upsertMeta('meta[property="og:type"]', 'property', 'og:type', metadata.schema?.['@type'] === 'Product' ? 'product' : 'website');
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonical);
  upsertMeta('meta[property="og:image"]', 'property', 'og:image', image);
  upsertMeta('meta[property="og:image:alt"]', 'property', 'og:image:alt', title);
  upsertMeta('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', image);

  let canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalLink) {
    canonicalLink = document.createElement('link');
    canonicalLink.rel = 'canonical';
    document.head.appendChild(canonicalLink);
  }
  canonicalLink.href = canonical;

  let schemaScript = document.getElementById('thingly-seo-schema') as HTMLScriptElement | null;
  if (metadata.schema) {
    if (!schemaScript) {
      schemaScript = document.createElement('script');
      schemaScript.id = 'thingly-seo-schema';
      schemaScript.type = 'application/ld+json';
      document.head.appendChild(schemaScript);
    }
    schemaScript.textContent = JSON.stringify(metadata.schema).replace(/</g, '\\u003c');
  } else {
    schemaScript?.remove();
  }
}

export function getPageSeo(pathname: string, products: Product[]): SeoMetadata {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const productSlug = cleanPath.startsWith('/product/') ? cleanPath.slice('/product/'.length) : '';
  const product = productSlug ? products.find((item) => item.slug === productSlug && item.status === 'active') : undefined;

  if (product) {
    const image = product.images[0] || product.variants.find((variant) => variant.imageUrl)?.imageUrl;
    const schema: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.title,
      description: product.description,
      sku: product.sku,
      image: product.images.map((url) => absoluteImageUrl(url)),
      brand: { '@type': 'Brand', name: SITE_NAME },
      offers: {
        '@type': 'Offer',
        url: `${SITE_ORIGIN}/product/${encodeURIComponent(product.slug)}`,
        priceCurrency: 'BDT',
        price: product.basePrice.toFixed(2),
        availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
      },
    };
    if (product.rating > 0 && product.reviewCount > 0) {
      schema.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: product.rating,
        reviewCount: product.reviewCount,
      };
    }
    return {
      title: `${product.title} | ${SITE_NAME}`,
      description: product.description,
      path: `/product/${encodeURIComponent(product.slug)}`,
      image,
      schema,
    };
  }

  if (cleanPath === '/') {
    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      path: '/',
      schema: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        url: SITE_ORIGIN,
      },
    };
  }
  if (cleanPath === '/shop') {
    return {
      title: `Shop Lifestyle Objects & Ambient Lighting | ${SITE_NAME}`,
      description: 'Browse ambient lighting, kinetic desk objects, and curated decor from Thingly. Delivery across Bangladesh.',
      path: '/shop',
    };
  }
  if (cleanPath === '/about') {
    return {
      title: `About ${SITE_NAME} | Thoughtful Objects for Everyday Spaces`,
      description: 'Learn about Thingly and our collection of expressive lifestyle objects, ambient lighting, and room decor.',
      path: '/about',
    };
  }

  const privatePath = ['/checkout', '/account', '/track-order'].includes(cleanPath) ||
    cleanPath.startsWith('/order/') || cleanPath.startsWith('/admin');
  return {
    title: privatePath ? `${SITE_NAME} | Your Store` : `${SITE_NAME} | Page not found`,
    description: DEFAULT_DESCRIPTION,
    path: cleanPath,
    indexable: false,
  };
}
