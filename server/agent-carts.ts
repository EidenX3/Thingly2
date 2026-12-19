import { randomBytes, createHash } from 'node:crypto';
import { Router, type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { storeOrigin } from '../src/lib/store-info.ts';
import type { Catalog } from './commerce.ts';

const version = '2026-04-17';
const token = () => randomBytes(32).toString('base64url');
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const request = z.strictObject({
  line_items: z
    .array(
      z.strictObject({
        id: z.string().regex(/^t_[a-f0-9]{32}$/),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1)
    .max(20),
  locale: z.string().max(32).optional(),
});
type Lines = z.infer<typeof request>['line_items'];
function price(lines: Lines, products: Catalog) {
  const items = lines.map(({ id, quantity }) => {
    const p = products.find((p) => p.variants.some((v) => v.id === id));
    const v = p?.variants.find((v) => v.id === id);
    if (!p || !v || v.stock < quantity) return;
    return {
      id: 'li_' + id,
      item: { id, name: v.variantId ? p.title + ' — ' + v.title : p.title, unit_amount: v.price.amount },
      quantity,
      totals: [{ type: 'subtotal', display_text: 'Subtotal', amount: v.price.amount * quantity }],
    };
  });
  if (items.includes(undefined)) return;
  const total = items.reduce((sum, line) => sum + line!.totals[0].amount, 0);
  return {
    line_items: items,
    currency: 'bdt',
    totals: [
      { type: 'subtotal', display_text: 'Subtotal', amount: total },
      { type: 'total', display_text: 'Estimated total before delivery and tax', amount: total },
    ],
  };
}
type Session = {
  expires: number;
  id?: string;
  share?: string;
  lines?: Lines;
  busy?: boolean;
  used: Set<string>;
  replay?: { key: string; signature: string; status: number; result: object };
};
export function registerCarts(app: Express, fresh: () => Promise<Catalog>, read: () => Promise<Catalog>) {
  const sessions = new Map<string, Session>();
  const api = Router();
  app.get('/.well-known/acp.json', (_req, res) =>
    res.json({
      protocol: {
        name: 'acp',
        version,
        supported_versions: [version],
        documentation_url: storeOrigin + '/acp/guide',
      },
      api_base_url: storeOrigin + '/acp',
      transports: ['rest'],
      capabilities: { services: ['carts'], extensions: [] },
    }),
  );
  api.use(rateLimit({ windowMs: 60000, limit: 40, standardHeaders: true, legacyHeaders: false }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    for (const [key, s] of sessions) if (s.expires <= Date.now()) sessions.delete(key);
    next();
  });
  api.get('/guide', (_req, res) =>
    res
      .type('text/plain')
      .send(
        [
          'Thingly ACP carts 2026-04-17. One anonymous cart per session, expires in 10 minutes or on restart.',
          'GET /acp/feeds/bd/products for variant IDs. POST /acp/session with {} to obtain a cart-only bearer token.',
          'Use Authorization: Bearer <token>, API-Version: 2026-04-17 and a fresh Idempotency-Key per mutation.',
          'POST /acp/carts with {"line_items":[{"id":"<variant ID>","quantity":1}]}. Send no buyer or payment data.',
          'GET or PUT /acp/carts/{id}. PUT replaces all items. POST /acp/carts/{id}/cancel with {} to cancel.',
          'Open continue_url for customer review. No reservation or order is created. Final prices and fees are checked on Thingly.',
        ].join('\n'),
      ),
  );
  api.get('/feeds/bd', (_req, res) => res.json({ id: 'bd', target_country: 'BD' }));
  api.get('/feeds/bd/products', (_req, res) => {
    void read()
      .then((rows) =>
        res.json({
          products: rows.map((p) => ({
            id: p.id,
            title: p.title,
            url: p.url,
            description: p.description,
            variants: p.variants.map(({ id, title, url, price, availability }) => ({
              id,
              title,
              url,
              price,
              availability,
            })),
          })),
        }),
      )
      .catch(() => res.sendStatus(503));
  });
  api.post('/session', rateLimit({ windowMs: 60000, limit: 5 }), (req, res) => {
    if (!z.strictObject({}).safeParse(req.body).success) return res.sendStatus(400);
    if (sessions.size >= 1000) return res.sendStatus(503);
    const access_token = token();
    sessions.set(digest(access_token), { expires: Date.now() + 600000, used: new Set() });
    res.status(201).json({ access_token, token_type: 'Bearer', expires_in: 600, scope: 'cart' });
  });
  // Read-only fragment handle, separate from the credential that edits a cart.
  api.post('/review', (req, res) => {
    const parsed = z.strictObject({ share: z.string().length(43) }).safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const session = [...sessions.values()].find((s) => s.share === parsed.data.share);
    if (!session?.lines) return res.sendStatus(404);
    void fresh()
      .then((rows) => {
        if (session.share !== parsed.data.share || !session.lines || session.expires <= Date.now())
          return res.sendStatus(410);
        if (!price(session.lines, rows)) return res.sendStatus(409);
        return res.json(
          session.lines.map((line) => {
            const p = rows.find((p) => p.variants.some((v) => v.id === line.id))!;
            const v = p.variants.find((v) => v.id === line.id)!;
            return {
              productId: p.id,
              variantId: v.variantId,
              quantity: line.quantity,
              amount: v.price.amount,
            };
          }),
        );
      })
      .catch(() => res.sendStatus(503));
  });
  api.all(['/carts', '/carts/:id', '/carts/:id/cancel'], async (req, res) => {
    const fail = (status: number, code: string) =>
      res.status(status).json({ type: 'invalid_request', code, message: code.replaceAll('_', ' ') });
    const raw = req.get('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
    const s = raw ? sessions.get(digest(raw)) : undefined;
    if (!s) return fail(401, 'unauthorized');
    if (req.get('API-Version') !== version) return fail(400, 'unsupported_version');
    const id = (req.params as { id?: string }).id;
    const cancel = req.path.endsWith('/cancel');
    if (!(cancel ? req.method === 'POST' : id ? ['GET', 'PUT'].includes(req.method) : req.method === 'POST'))
      return fail(405, 'unsupported_operation');
    const write = req.method !== 'GET';
    const key = req.get('Idempotency-Key') || '';
    const signature = digest(JSON.stringify([req.method, req.path, req.body]));
    if (write && (!key || key.length > 255)) return fail(400, 'missing_idempotency_key');
    if (write && s.replay?.key === key)
      return s.replay.signature === signature
        ? res.status(s.replay.status).json(s.replay.result)
        : fail(409, 'key_conflict');
    if (write && s.used.has(key)) return fail(409, 'stale_key');
    if (write && !cancel && s.used.size >= 50) return fail(429, 'session_limit');
    if (id && (id !== s.id || !s.lines)) return fail(404, 'not_found');
    if (!id && s.id) return fail(409, 'cart_already_created');
    if (s.busy) return fail(409, 'retry_later');
    if (cancel && !z.strictObject({}).safeParse(req.body ?? {}).success) return fail(400, 'invalid_request');
    const lines = write && !cancel ? request.safeParse(req.body).data?.line_items : s.lines;
    if (!lines || new Set(lines.map((l) => l.id)).size !== lines.length) return fail(400, 'invalid_items');
    s.busy = true;
    try {
      const quote = cancel ? { currency: 'bdt', line_items: [], totals: [] } : price(lines, await fresh());
      if (!quote) return fail(422, 'unavailable_items');
      if (s.expires <= Date.now()) return fail(410, 'expired');
      s.id ??= token();
      if (write) {
        s.share = cancel ? undefined : token();
        s.lines = cancel ? undefined : lines;
      }
      const result = {
        id: s.id,
        ...quote,
        expires_at: new Date(cancel ? Date.now() : s.expires).toISOString(),
        ...(s.share ? { continue_url: storeOrigin + '/shop#review=' + s.share } : {}),
      };
      const status = id ? 200 : 201;
      if (write) {
        s.used.add(key);
        s.replay = { key, signature, status, result };
      }
      return res.status(status).json(result);
    } catch {
      return fail(503, 'temporarily_unavailable');
    } finally {
      s.busy = false;
    }
  });
  app.use('/acp', api);
}
