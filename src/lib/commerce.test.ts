import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { registerCommerce } from '../../server/commerce.ts';

test('public commerce and isolated cart journeys', async (t) => {
  let stock = 3;
  const db = {
    product: {
      findMany: async ({ where, select }: any) => {
        assert.deepEqual(where, { status: 'ACTIVE', category: { status: 'ACTIVE' } });
        assert.ok(!select.costPerItem && !select.variants.select.costPerItem);
        return [
          {
            id: 'lamp',
            name: 'Lamp',
            description: 'Desk lamp',
            slug: 'lamp',
            costPerItem: 123,
            category: { name: 'Lights' },
            media: [
              { id: 'a', url: '/a.jpg' },
              { id: 'b', url: '/b.jpg' },
            ],
            variants: ['red', 'blue'].map((id, i) => ({
              id,
              name: id,
              price: new Prisma.Decimal('122.05'),
              stock: i ? 0 : stock,
              mediaId: i ? 'b' : 'a',
            })),
          },
        ];
      },
    },
  };
  const app = express();
  app.use(express.json());
  registerCommerce(app, () => db as unknown as PrismaClient);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const call = (path: string, body?: unknown, token = '', key = '', method = body ? 'POST' : 'GET') =>
    fetch('http://127.0.0.1:' + addr.port + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
        'Idempotency-Key': key,
        'API-Version': '2026-04-17',
      },
      body: JSON.stringify(body),
    });
  const data = async (path: string, body?: unknown) => {
    const r = await call(path, body);
    assert.ok(r.ok, path);
    return r.json();
  };
  const rows = (await (await call('/feeds/chatgpt.jsonl')).text())
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));
  const id = rows[0].item_id;
  await t.test('variant-specific BDT feed, availability and public fields', async () => {
    assert.equal(rows.length, 2);
    assert.equal(rows[0].price, '122.05 BDT');
    assert.equal(rows[1].availability, 'out_of_stock');
    assert.equal(rows[1].image_url, 'https://thingly.store/b.jpg');
    assert.match(rows[1].url, /variant=blue/);
    assert.equal(rows[0].store_country, 'BD');
    assert.notEqual(rows[1].item_id, id);
    assert.doesNotMatch(JSON.stringify(rows), /costPerItem|"stock"/);
    assert.equal((await data('/acp/feeds/bd/products')).products[0].variants[0].id, id);
  });
  await t.test('UCP search, lookup, detail and invalid inputs', async () => {
    const search = await data('/ucp/catalog/search', { query: 'lamp', filters: { price: { max: 12205 } } });
    assert.equal(search.products[0].variants[0].price.amount, 12205);
    assert.doesNotMatch(JSON.stringify(search), /costPerItem|"stock"/);
    assert.equal(
      (await data('/ucp/catalog/search', { filters: { price: { max: 12204 } } })).products.length,
      0,
    );
    assert.equal((await data('/ucp/catalog/lookup', { ids: [id] })).products[0].variants.length, 1);
    assert.equal((await data('/ucp/catalog/product', { id: 'lamp' })).product.variants.length, 2);
    assert.equal((await call('/ucp/catalog/product', { id: 'missing' })).status, 404);
    assert.equal((await call('/ucp/catalog/search', { pagination: { limit: 900 } })).status, 400);
    assert.deepEqual((await data('/.well-known/ucp')).ucp.payment_handlers, {});
    assert.deepEqual((await data('/.well-known/acp.json')).capabilities.services, ['carts']);
  });
  await t.test(
    'cart auth, replay, tampering, stock changes, review, cancel and payment isolation',
    async () => {
      const token = (await data('/acp/session', {})).access_token;
      const other = (await data('/acp/session', {})).access_token;
      const path = '/acp/carts',
        body = { line_items: [{ id, quantity: 2 }] };
      assert.equal((await call(path, body)).status, 401);
      assert.equal((await call(path, body, token)).status, 400);
      assert.equal((await call(path, { ...body, buyer: {} }, token, 'x')).status, 400);
      assert.equal((await call(path, { ...body, price: 0 }, token, 'x')).status, 400);
      assert.equal((await call(path, { line_items: [{ id, quantity: 4 }] }, token, 'x')).status, 422);
      const created = await call(path, body, token, 'a');
      assert.equal(created.status, 201);
      const cart = await created.json(),
        url = path + '/' + cart.id;
      assert.equal(cart.totals[1].amount, 24410);
      assert.deepEqual(await (await call(path, body, token, 'a')).json(), cart);
      assert.equal((await call(url, undefined, other)).status, 404);
      assert.equal((await call(url, undefined, token)).status, 200);
      const share = { share: cart.continue_url.split('=')[1] };
      assert.equal((await data('/acp/review', share))[0].variantId, 'red');
      stock = 1;
      assert.equal((await call('/acp/review', share)).status, 409);
      const updated = await call(url, { line_items: [{ id, quantity: 1 }] }, token, 'b', 'PUT');
      assert.equal(updated.status, 200);
      assert.equal((await call('/acp/review', share)).status, 404);
      assert.equal((await call(url + '/cancel', {}, token, 'c')).status, 200);
      assert.equal((await call(url, undefined, token)).status, 404);
      assert.equal((await call('/acp/checkout_sessions', {}, token, 'd')).status, 404);
      assert.equal((await call('/ucp/payments', {})).status, 404);
    },
  );
});
