import test from 'node:test';
import assert from 'node:assert/strict';
import {metaEvent} from './meta-events.ts';

test('ad events omit private routes and unapproved event types',()=>{
  for(const path of ['//','/admin','/account','/order/TH-1','/track-order','/shop?email=test'])assert.equal(metaEvent('page_view',path),null);
  assert.equal(metaEvent('login','/'),null);
  assert.equal(metaEvent('purchase','/checkout',1200),null);
  assert.deepEqual(metaEvent('purchase','/checkout',1200,'event-1'),{event:'Purchase',data:{currency:'BDT',value:1200},eventID:'event-1'});
  assert.equal(metaEvent('view_item','/product/lamp')?.event,'ViewContent');
  assert.equal(metaEvent('add_to_cart','/shop')?.event,'AddToCart');
  assert.equal(metaEvent('begin_checkout','/checkout')?.event,'InitiateCheckout');
});
