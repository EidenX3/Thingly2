import {contactEmail,homeTitle,infoPage,intro,profiles,type PublicItem} from '../src/lib/store-info.ts';

export function escapeHtml(value:string){
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
export const markdown=(value:string)=>value.replace(/\s+/g,' ').replace(/[\\\[\]()*_<>#`]/g,c=>'\\'+c);
export const links=[['Shop','/shop'],['Checkout','/checkout'],['About Thingly','/about'],['Contact','/contact'],['Terms of sale','/terms'],['Track your order','/track-order']];
export function llms(origin:string,email:string){
  return ['# Thingly Bangladesh','', '> '+intro,'','## Store',
    ...links.map(([label,path])=>'- ['+label+']('+origin+path+')'),
    '- [All public product URLs]('+origin+'/sitemap.xml)',
    '','## Product information','Use current product pages for prices, stock and available variants. Request text/markdown for a concise representation.',
    '- [API catalog]('+origin+'/.well-known/api-catalog)',
    '- [Agent registration and access]('+origin+'/auth.md)',
    '- [Agent skills]('+origin+'/.well-known/agent-skills/index.json)',
    '- [A2A catalog assistant]('+origin+'/.well-known/agent-card.json)',
    '- [MCP server card]('+origin+'/.well-known/mcp/server-card.json)',
    '- [Read-only catalog tools]('+origin+'/mcp) via JSON-RPC POST. Use search_products and get_product.',
    '','## Support','- [Email Thingly](mailto:'+contactEmail(email)+')',
    ...profiles.map(p=>'- ['+p.name+']('+p.url+')'),''].join('\n');
}

export function publicCopy(path:string,origin:string,email:string,items:PublicItem[]=[],product?:{title:string;description:string;price:string;stock:number;sku:string;preorder?:boolean;variants?:{name:string;price:string;stock:number}[]},hero?:{title:string;subtitle:string}){
  const about=infoPage(path);
  const title=product?.title??about?.title??(path==='/shop'?'Shop Thingly':homeTitle);
  const paragraphs=[product?.description??about?.description??intro];
  if(path==='/' || path==='/shop') paragraphs.push('Choose a product and select a variant to add to cart. At checkout, pay with bKash or choose cash on delivery.');
  if(path==='/' && hero) paragraphs.push(hero.title,hero.subtitle);
  const price=(value:string,stock:number,preorder?:boolean)=>'৳'+value+' · '+(preorder?(stock>0?'Preorder · ships when available':'Preorders full'):(stock>0?'In stock':'Out of stock'));
  if(product) paragraphs.push('SKU '+product.sku+' · '+price(product.price,product.stock,product.preorder),...(product.variants??[]).map(v=>v.name+' · '+price(v.price,v.stock,product.preorder)));
  const nav=[...links.map(([name,url])=>({name,url:origin+url})),{name:contactEmail(email),url:'mailto:'+contactEmail(email)},...profiles];
  const list=items.map(p=>({name:p.title+' · '+price(p.basePrice.toFixed(2),p.stock,p.preorder),url:origin+'/product/'+encodeURIComponent(p.slug)}));
  const htmlLinks=(rows:typeof nav)=>rows.map(p=>'<li><a href="'+escapeHtml(p.url)+'">'+escapeHtml(p.name)+'</a></li>').join('');
  const mdLinks=(rows:typeof nav)=>rows.map(p=>'- ['+markdown(p.name)+']('+p.url+')').join('\n');
  const sections=about?.sections??[];
  const html='<main style="max-width:68rem;margin:auto;padding:2rem;line-height:1.65"><h1 style="font-size:2rem;font-weight:bold">'+escapeHtml(title)+'</h1>'+
    paragraphs.filter(Boolean).map(p=>'<p>'+escapeHtml(p)+'</p>').join('')+
    sections.map(([h,p])=>'<h2>'+escapeHtml(h)+'</h2><p>'+escapeHtml(p)+'</p>').join('')+
    (list.length?'<h2>Products</h2><ul>'+htmlLinks(list)+'</ul>':'')+
    '<nav><h2>Thingly customer care</h2><ul>'+htmlLinks(nav)+'</ul></nav></main>';
  const md=['# '+markdown(title),...paragraphs.filter(Boolean).map(markdown),
    ...sections.flatMap(([h,p])=>['## '+h,p]),...(list.length?['## Products',mdLinks(list)]:[]),
    '## Thingly customer care',mdLinks(nav),''].join('\n\n');
  return {html,md};
}
