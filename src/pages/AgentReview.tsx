import { useEffect, useState } from 'react';
import { useStore } from '../context/StoreContext.tsx';

type Selection = { productId: string; variantId?: string; amount: number; quantity: number };
async function review(share: string): Promise<Selection[]> {
  const response = await fetch('/acp/review', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ share }),
  });
  if (!response.ok) throw Error('Unavailable');
  return response.json();
}
export function AgentReview({ share }: { share: string }) {
  const { products, cart, addToCart, setCartOpen, navigate } = useStore();
  const [lines, setLines] = useState<Selection[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void review(share)
      .then(setLines)
      .catch(() => setFailed(true));
  }, [share]);
  const items = lines.map((line) => {
    const p = products.find((p) => p.id === line.productId);
    const v = p?.variants.find((v) => v.id === line.variantId);
    const existing = cart.find((c) => c.productId === line.productId && c.variantId === line.variantId);
    const valid =
      p &&
      (!line.variantId || v) &&
      Math.round((v?.price ?? p.basePrice) * 100) === line.amount &&
      (v?.stock ?? p.stock) >= line.quantity + (existing?.quantity ?? 0);
    return { ...line, valid, title: p?.title + (v ? ' — ' + v.name : '') };
  });
  async function accept() {
    setBusy(true);
    try {
      if (JSON.stringify(await review(share)) !== JSON.stringify(lines)) throw Error('Changed');
      for (const line of lines) addToCart(line.productId, line.variantId, line.quantity, false);
      window.history.replaceState(null, '', '/shop');
      navigate('/');
      setCartOpen(true);
    } catch {
      setFailed(true);
    }
  }
  return (
    <main className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-bold">Review suggested items</h1>
      <p className="my-4">
        You decide what goes into your cart. Delivery and taxes are calculated at checkout.
      </p>
      {failed || items.some((i) => !i.valid) ? (
        <p role="alert">
          This selection expired, changed or exceeds available stock. Your cart is unchanged.
        </p>
      ) : !items.length ? (
        <p role="status">Loading selection…</p>
      ) : (
        <>
          {items.map((i) => (
            <div className="flex justify-between gap-4 border-b py-4" key={i.productId + ':' + i.variantId}>
              <span>
                {i.quantity} × {i.title}
              </span>
              <strong>৳{((i.quantity * i.amount) / 100).toFixed(2)}</strong>
            </div>
          ))}
          <button
            disabled={busy}
            onClick={accept}
            className="my-6 rounded-full bg-indigo-600 px-6 py-3 text-white"
          >
            Add these items to my cart
          </button>
        </>
      )}
      <a className="block py-4 underline" href="/shop">
        Continue shopping
      </a>
    </main>
  );
}
