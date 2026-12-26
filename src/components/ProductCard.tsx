import {useState} from 'react';
import {Plus,Star} from 'lucide-react';
import {useStore} from '../context/StoreContext.tsx';
import {computeTotalStock,formatCurrency,resolveProductBadge} from '../lib/catalog-utils.ts';
import type {Product} from '../lib/types.ts';
import {ProductVisual} from './ProductVisual.tsx';

export function ProductCard({product:p,onOpen}:{product:Product;onOpen?:()=>void}){
  const {categories,settings,navigate,addToCart}=useStore();
  const [hover,setHover]=useState(false);
  const stock=computeTotalStock(p.stock,p.variants);
  const sale=p.compareAtPrice && p.compareAtPrice>p.basePrice?p.compareAtPrice:0;
  const label=p.preorder?'Preorder':resolveProductBadge(p,settings)||(sale?'−'+Math.round(100*(1-p.basePrice/sale))+'%':'');
  const url='/product/'+p.slug;
  return <article data-product-card="" className="object-tile">
    <a href={url} onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)}
      onClick={e=>{e.preventDefault();onOpen?.();navigate(url)}} aria-label={'View '+p.title}>
      <div className="object-image">
        <ProductVisual src={(hover&&p.images[1])||p.images[0]} alt={p.title} sku={p.sku} dimensions={p.dimensions}/>
        {label&&<b>{label}</b>}
      </div>
      <div className="object-kind">{categories.find(c=>c.id===p.categoryId)?.name}<span><Star size={13} fill="currentColor"/> {p.rating.toFixed(1)}</span></div>
      <h3>{p.title}</h3>
    </a>
    <div className="object-price"><div>{formatCurrency(p.basePrice)} {sale>0&&<s>{formatCurrency(sale)}</s>}
      <small>{stock>0?stock+(p.preorder?' available to preorder':' in stock'):p.preorder?'Preorders full':'Sold out'}</small></div>
      <button disabled={stock<=0} aria-label={(p.preorder?'Preorder ':'Add ')+p.title+' to bag'} onClick={()=>addToCart(p.id,undefined,1,true)}><Plus size={22}/></button>
    </div>
  </article>
}
