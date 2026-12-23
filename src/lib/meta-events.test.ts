import test from 'node:test';
import assert from 'node:assert/strict';
import {metaEvent, metaPixelUrl} from './meta-events.ts';

test('ad events omit private routes and unapproved event types',()=>{
  for(const path of ['/admin','/account','/order/TH-1','/track-order','/shop?email=test'])assert.equal(metaEvent('page_view',path),null);
  assert.equal(metaEvent('login','/'),null);
  assert.equal(metaEvent('purchase','/checkout',1200),null);
  assert.deepEqual(metaEvent('purchase','/checkout',1200,'event-1'),{event:'Purchase',data:{currency:'BDT',value:1200},eventID:'event-1'});
  assert.equal(metaEvent('view_item','/product/lamp')?.event,'ViewContent');
  assert.equal(metaEvent('add_to_cart','/shop')?.event,'AddToCart');
  assert.equal(metaEvent('begin_checkout','/checkout')?.event,'InitiateCheckout');
});

test('Meta image beacons use the configured pixel and preserve the checkout deduplication ID', () => {
  const origin = 'https://www.thingly.store';
  const page = new URL(metaPixelUrl('1518047650260757', origin, '/', metaEvent('page_view', '/')!));
  assert.equal(page.origin, 'https://www.facebook.com');
  assert.equal(page.pathname, '/tr/');
  assert.equal(page.searchParams.get('id'), '1518047650260757');
  assert.equal(page.searchParams.get('ev'), 'PageView');
  assert.equal(page.searchParams.get('dl'), origin + '/');
  assert.equal(page.searchParams.get('noscript'), '1');
  assert.ok(page.searchParams.get('eid'));
  const purchase = new URL(metaPixelUrl('1518047650260757', origin, '/checkout', metaEvent('purchase', '/checkout', 1200, 'event-1')!));
  assert.equal(purchase.searchParams.get('eid'), 'event-1');
  assert.equal(purchase.searchParams.get('cd[value]'), '1200');
  assert.equal(purchase.searchParams.get('cd[currency]'), 'BDT');
});
