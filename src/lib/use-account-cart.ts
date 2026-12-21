import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import type { CartItem } from './types.ts';

const emptyCart: CartItem[] = [];
export const cartStorageKey = (owner: string) => 'thingly_cart_v2:' + owner;

export function useAccountCart(owner: string | null) {
  const scope = useRef(owner);
  scope.current = owner;
  const stored = useMemo(() => {
    if (!owner) return emptyCart;
    try {
      const items: unknown = JSON.parse(localStorage.getItem(cartStorageKey(owner)) ?? '[]');
      return Array.isArray(items) ? items as CartItem[] : emptyCart;
    } catch {
      return emptyCart;
    }
  }, [owner]);
  const [active, setActive] = useState<{ owner: string; items: CartItem[] }>();
  const cart = owner && active?.owner === owner ? active.items : stored;
  const setCart = useCallback((update: SetStateAction<CartItem[]>) => {
    if (!owner || scope.current !== owner) return;
    setActive(previous => {
      const base = previous?.owner === owner ? previous.items : stored;
      return { owner, items: typeof update === 'function' ? update(base) : update };
    });
  }, [owner, stored]);

  useEffect(() => {
    if (!active) return;
    try {
      localStorage.setItem(cartStorageKey(active.owner), JSON.stringify(active.items));
    } catch { /* The active cart remains available for this session. */ }
  }, [active]);

  useEffect(() => {
    // The old key had no account owner, so it cannot be moved safely.
    try { localStorage.removeItem('thingly_cart_v1'); } catch { /* Storage may be disabled. */ }
  }, []);
  return { cart, setCart, scope };
}
