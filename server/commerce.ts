import { createHash } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { visible } from './catalog-agent.ts';
import { storeOrigin as base } from '../src/lib/store-info.ts';
import { registerCarts } from './agent-carts.ts';

const version = '2026-08-25';
const docs = 'https://ucp.dev/' + version;
const capability = (op: string) => 'dev.ucp.shopping.catalog.' + op;
const profile = {
  ucp: {
    version,
    services: {
      'dev.ucp.shopping': [
        {
          version,
          transport: 'rest',
          endpoint: base + '/ucp',
          spec: docs + '/specification/overview',
          schema: docs + '/services/shopping/rest.openapi.json',
        },
      ],
    },
    capabilities: Object.fromEntries(
      ['search', 'lookup'].map((op) => [
        capability(op),
        [
          {
            version,
            spec: docs + '/specification/shopping/catalog/' + op,
            schema: docs + '/schemas/shopping/catalog_' + op + '.json',
          },
        ],
      ]),
    ),
    payment_handlers: {},
  },
};

function image(value?: string) {
  if (!value) return;
  const illustration = value.match(/^svg:(diffuser|hex-panels|ferrofluid|moon-lamp)$/);
  if (illustration) return base + '/products/illustration-' + illustration[1] + '.png';
  try {
    const url = new URL(value, base);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash)
      return url.href;
  } catch {
    /* omit invalid media */
  }
}
const money = (amount: number) => ({ amount, currency: 'BDT' });
const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 5000);
const media = (url?: string) => (url ? [{ type: 'image', url }] : []);
const itemId = (product: string, variant?: string) =>
  't_' +
  createHash('sha256')
    .update(JSON.stringify([product, variant]))
    .digest('hex')
    .slice(0, 32);

async function snapshot(db: PrismaClient) {
  const rows = await db.product.findMany({
    where: visible,
    orderBy: { id: 'asc' },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      price: true,
      stock: true,
      preorder: true,
      category: { select: { name: true } },
      media: {
        where: { mediaType: 'IMAGE' },
        select: { url: true, id: true },
        orderBy: { sortOrder: 'asc' },
      },
      variants: {
        select: { id: true, name: true, price: true, stock: true, mediaId: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      },
    },
  });
  return rows.map((p) => {
    const url = base + '/product/' + encodeURIComponent(p.slug);
    const cover = p.media.map((m) => image(m.url)).find(Boolean);
    const description = { plain: (p.preorder ? 'Preorder. Ships when available. ' : '') + (plain(p.description) || p.name) };
    const variants = (
      p.variants.length
        ? p.variants
        : [{ id: undefined, name: p.name, price: p.price, stock: p.stock, mediaId: null }]
    ).map((v) => {
      const src = image(p.media.find((m) => m.id === v.mediaId)?.url) || cover;
      return {
        id: itemId(p.id, v.id),
        title: v.name,
        description,
        price: money(v.price.mul(100).toNumber()),
        url: v.id ? url + '?variant=' + encodeURIComponent(v.id) : url,
        media: media(src),
        availability: { available: v.stock > 0 },
        variantId: v.id,
        stock: v.stock,
        preorder: p.preorder,
      };
    });
    const amounts = variants.map((v) => v.price.amount);
    return {
      id: p.id,
      title: p.name,
      description,
      url,
      media: media(cover),
      categories: [{ value: p.category.name, taxonomy: 'merchant' }],
      price_range: { min: money(Math.min(...amounts)), max: money(Math.max(...amounts)) },
      variants,
    };
  });
}
export type Catalog = Awaited<ReturnType<typeof snapshot>>;
function publicProduct(p: Catalog[number]) {
  return { ...p, variants: p.variants.map(({ stock, variantId, preorder, ...v }) => v) };
}
function feed(products: Catalog) {
  const lines = products.flatMap((p) =>
    p.variants.flatMap((v) => {
      const image_url = v.media[0]?.url;
      if (!image_url) return [];
      return [
        JSON.stringify({
          item_id: v.id,
          title: (v.variantId ? p.title + ' — ' + v.title : p.title).slice(0, 150),
          description: p.description.plain,
          url: v.url,
          brand: 'Thingly',
          seller_name: 'Thingly',
          image_url,
          availability: v.availability.available ? (v.preorder ? 'pre_order' : 'in_stock') : 'out_of_stock',
          price: (v.price.amount / 100).toFixed(2) + ' BDT',
          target_countries: ['BD'],
          store_country: 'BD',
          ...(v.variantId ? { item_group_id: p.id } : {}),
        }),
      ];
    }),
  );
  return lines.length ? lines.join('\n') + '\n' : '';
}

const id = z.string().min(1).max(191);
const context = z
  .strictObject({
    address_country: z.literal('BD').optional(),
    address_region: z.string().max(80).optional(),
    intent: z.string().max(200).optional(),
  })
  .optional();
const lookup = z.strictObject({ ids: z.array(id).min(1).max(50), context });
const detail = z.strictObject({ id, context });
const amount = z.number().int().nonnegative();
const search = z.strictObject({
  query: z.string().trim().max(100).optional(),
  context,
  filters: z
    .strictObject({
      categories: z.array(z.string().max(180)).max(20).optional(),
      price: z.strictObject({ min: amount.optional(), max: amount.optional() }).optional(),
    })
    .optional(),
  pagination: z
    .strictObject({
      limit: z.number().int().min(1).max(50).optional(),
      cursor: z
        .string()
        .regex(/^\d{1,9}$/)
        .optional(),
    })
    .optional(),
});
export function registerCommerce(app: Express, getDb: () => PrismaClient) {
  // Coalesce simultaneous public reads. A failed refresh never serves stale inventory.
  let pending: Promise<Catalog> | undefined,
    until = 0;
  const read = () => {
    if (!pending || Date.now() >= until) {
      until = Infinity;
      pending = snapshot(getDb()).then(
        (rows) => {
          until = Date.now() + 15000;
          return rows;
        },
        (err) => {
          pending = undefined;
          throw err;
        },
      );
    }
    return pending;
  };
  const limit = (max: number) =>
    rateLimit({ windowMs: 60000, limit: max, standardHeaders: true, legacyHeaders: false });
  const run = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
    void fn(req, res).catch(() =>
      res.status(503).set('Retry-After', '30').json({ error: 'Catalog temporarily unavailable' }),
    );
  };
  app.get('/.well-known/ucp', (_req, res) => res.json(profile));
  app.get(
    '/feeds/chatgpt.jsonl',
    limit(10),
    run(async (_req, res) => {
      res
        .type('application/x-ndjson')
        .set('Cache-Control', 'public, max-age=15')
        .send(feed(await read()));
    }),
  );
  app.use('/ucp', limit(45));
  app.post(
    '/ucp/catalog/search',
    run(async (req, res) => {
      const parsed = search.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid search' });
      const { query, filters, pagination } = parsed.data;
      const terms = query?.toLowerCase().split(/\s+/) ?? [];
      const start = Number(pagination?.cursor ?? 0),
        size = pagination?.limit ?? 20;
      const matches = (await read()).filter((p) => {
        const category = p.categories[0].value;
        const text = [category, p.title, p.description.plain, ...p.variants.map((v) => v.title)]
          .join(' ')
          .toLowerCase();
        return (
          terms.every((t) => text.includes(t)) &&
          (!filters?.categories?.length || filters.categories.includes(category)) &&
          p.variants.some(
            (v) =>
              v.price.amount >= (filters?.price?.min ?? 0) &&
              v.price.amount <= (filters?.price?.max ?? Infinity),
          )
        );
      });
      const more = start + size < matches.length;
      return res.json({
        ucp: { version, capabilities: { [capability('search')]: [{ version }] } },
        products: matches.slice(start, start + size).map(publicProduct),
        pagination: {
          has_next_page: more,
          total_count: matches.length,
          ...(more ? { cursor: String(start + size) } : {}),
        },
      });
    }),
  );
  for (const single of [false, true]) {
    app.post(
      '/ucp/catalog/' + (single ? 'product' : 'lookup'),
      run(async (req, res) => {
        const parsed = (single ? detail : lookup).safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Invalid product lookup' });
        const ids = 'id' in parsed.data ? [parsed.data.id] : parsed.data.ids;
        const products = (await read())
          .filter((p) => ids.includes(p.id) || p.variants.some((v) => ids.includes(v.id)))
          .map((p) => {
            const product = publicProduct(p);
            if (single) return product;
            const variants = product.variants
              .map((v, i) => ({
                ...v,
                inputs: [
                  ...(ids.includes(p.id) && i === 0 ? [{ id: p.id, match: 'featured' }] : []),
                  ...(ids.includes(v.id) ? [{ id: v.id, match: 'exact' }] : []),
                ],
              }))
              .filter((v) => v.inputs.length);
            const amounts = variants.map((v) => v.price.amount);
            return {
              ...product,
              variants,
              price_range: { min: money(Math.min(...amounts)), max: money(Math.max(...amounts)) },
            };
          });
        const ucp = { version, capabilities: { [capability('lookup')]: [{ version }] } };
        if (single && !products.length)
          return res
            .status(404)
            .json({ ucp, messages: [{ type: 'error', code: 'not_found', content: 'Unknown product' }] });
        return res.json(single ? { ucp, product: products[0] } : { ucp, products });
      }),
    );
  }
  registerCarts(app, () => snapshot(getDb()), read);
  app.use(['/ucp', '/acp', '/feeds/chatgpt.jsonl'], (_req, res) =>
    res.status(404).json({ error: 'Unsupported operation' }),
  );
}
