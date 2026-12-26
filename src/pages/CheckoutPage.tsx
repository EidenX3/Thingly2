import {useStore} from '../context/StoreContext.tsx';
import {calculateCartTotals,formatCurrency,getEffectiveUnitPrice,getVariantImageSource} from '../lib/catalog-utils.ts';
import {ProductVisual} from '../components/ProductVisual.tsx';

export function CheckoutPage(){
  const {cart,products,settings,appliedCoupon,setCartOpen,navigate}=useStore();
  const totals=calculateCartTotals(cart,products,settings,'STANDARD',appliedCoupon);
  if(!cart.length)return <main className="receipt"><h1>Your bag is empty</h1><button onClick={()=>navigate('/shop')}>Browse objects →</button></main>;
  return <main className="receipt">
    <button onClick={()=>setCartOpen(true)}>← Edit bag</button>
    <h1>Checkout</h1>
    <p>Design preview only. No orders or payments can be made here.</p>
    <form inert onSubmit={e=>e.preventDefault()}>
      <div>{[['Contact','Full name','Email','Mobile number'],['Delivery in Bangladesh','Street address','Division','District','Thana','Postal code'],['Payment','Cash on delivery or bKash']].map(([title,...fields],i)=>
        <section key={title}><h2><span>0{i+1}</span>{title}</h2>{fields.map(label=><div className="dummy-field" key={label}>{label}</div>)}</section>)}
      </div>
      <aside><h2>Order summary</h2>
          <div className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
            {cart.map((item) => {
              const product = products.find((p) => p.id === item.productId);
              if (!product) return null;
              const variant = product.variants.find((v) => v.id === item.variantId);
              const unitPrice = getEffectiveUnitPrice(product, item.variantId);
              return (
                <div key={`${item.productId}-${item.variantId || 'base'}`} className="py-3 flex gap-3">
                  <div className="w-16 h-16 rounded-lg bg-gray-100 overflow-hidden shrink-0">
                    <ProductVisual
                      src={getVariantImageSource(product, variant)}
                      alt={product.title}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-gray-900 truncate">
                      {product.title}
                    </div>
                    <div className="text-xs text-gray-500">
                      {variant ? `${variant.name} · ` : ''}Qty {item.quantity}
                    </div>
                    {product.preorder && <p className="mt-1 text-xs font-semibold text-amber-700">Preorder</p>}
                  </div>
                  <div className="text-sm font-mono-num font-semibold text-gray-900">
                    {formatCurrency(unitPrice * item.quantity)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="invoice-lines">
            <div className="flex justify-between text-gray-600">
              <span>Subtotal</span>
              <span className="font-mono-num">{formatCurrency(totals.subtotal)}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Promo ({appliedCoupon?.code})</span>
                <span className="font-mono-num">-{formatCurrency(totals.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-gray-600">
              <span>Shipping (Standard)</span>
              <span className="font-mono-num">
                {formatCurrency(totals.shippingAmount)}
              </span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>Estimated Tax ({Math.round(settings.taxRate * 100)}%)</span>
              <span className="font-mono-num">{formatCurrency(totals.taxAmount)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-gray-900 pt-2 border-t border-gray-200">
              <span>Total</span>
              <span className="font-mono-num">{formatCurrency(totals.total)}</span>
            </div>
          </div>


          <button type="button" disabled>Preview only — orders disabled</button>
      </aside>
    </form>
  </main>
}
