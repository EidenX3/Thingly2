import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderAuthEmail, sendBrandedAuthEmail } from '../../server/auth-emails.ts';
import { parseEmailAction } from './auth-action-link.ts';

test('verification emails include the official wordmark, an escaped CTA and a plain-text alternative', () => {
  const url = 'https://thinglyfinal.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=synthetic-fixture&continueUrl=https%3A%2F%2Fexample.invalid';
  const email = renderAuthEmail('verification', url);
  assert.match(email.subject, /^Verify your email address \| Thingly · [A-F0-9]{10}$/);
  assert.notEqual(email.subject, renderAuthEmail('verification', url).subject);
  assert.match(email.html, /thingly-invoice-logo.jpeg/);
  assert.match(email.html, /https:\/\/thingly\.store\/auth\/action#mode=verifyEmail&amp;oobCode=synthetic-fixture/);
  assert.ok(email.text.includes('https://thingly.store/auth/action#mode=verifyEmail&oobCode=synthetic-fixture'));
  assert.doesNotMatch(email.html, /continueUrl|firebaseapp\.com/);
  assert.throws(() => renderAuthEmail('verification', 'http://example.invalid/'));
  assert.throws(() => renderAuthEmail('password-reset', url));
  assert.equal(parseEmailAction(new URLSearchParams('mode=verifyEmail&mode=resetPassword&oobCode=synthetic-fixture')), null);
});

test('password reset uses the verified order sender by default and allows a dedicated sender', async context => {
  const names = ['RESEND_API_KEY', 'ORDER_EMAIL_FROM', 'AUTH_EMAIL_FROM'] as const;
  const previous = names.map(name => process.env[name]);
  context.after(() => names.forEach((name, index) => {
    const value = previous[index];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }));
  process.env.RESEND_API_KEY = 'local-test';
  process.env.ORDER_EMAIL_FROM = 'Thingly <orders@example.invalid>';
  delete process.env.AUTH_EMAIL_FROM;

  const requests: { from: string; to: string[]; html: string; subject: string }[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init.redirect, 'error');
    requests.push(JSON.parse(String(init.body)));
    return Response.json({ id: 'mock' });
  });
  const url = 'https://thinglyfinal.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=synthetic-fixture';
  await sendBrandedAuthEmail('password-reset', 'customer@example.invalid', url);
  process.env.AUTH_EMAIL_FROM = 'Thingly <accounts@example.invalid>';
  await sendBrandedAuthEmail('password-reset', 'customer@example.invalid', url);
  assert.deepEqual(requests.map(request => request.from), [
    'Thingly <orders@example.invalid>', 'Thingly <accounts@example.invalid>',
  ]);
  assert.deepEqual(requests[0].to, ['customer@example.invalid']);
  assert.match(requests[0].subject, /^Reset your password \| Thingly · [A-F0-9]{10}$/);
  assert.notEqual(requests[0].subject, requests[1].subject);
  assert.match(requests[0].html, /Reset my password/);
});
