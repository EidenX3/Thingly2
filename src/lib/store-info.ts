export const storeOrigin='https://thingly.store';
export const homeTitle='Ambient Lighting & Room Decor in Bangladesh | Thingly';
export const shopTitle='Shop Ambient Lamps & Desk Decor in Bangladesh | Thingly';
const productSearchNames = new Map([
  ['horizon-sunset-projection-lamp','Sunset Projection Lamp'],
  ['starry-night-galaxy-projector-lamp','Galaxy Projector Lamp'],
  ['equilibrium-kinetic-brass-pendulum','Kinetic Brass Pendulum'],
  ['hexa-acoustic-modular-light-panels','Modular Hexagon Light Panels'],
  ['luna-magnetic-floating-moon-lamp','Magnetic Floating Moon Lamp'],
  ['vortex-ferrofluid-magnetic-bottle','Ferrofluid Magnetic Bottle'],
  ['lumin-borosilicate-lamp-speaker','Borosilicate Lamp Speaker'],
  ['terracotta-mist-ultrasonic-diffuser','Ultrasonic Aroma Diffuser'],
  ['aero-levitating-ceramic-planter','Levitating Ceramic Planter'],
  ['chrono-nixie-filament-desk-clock','Nixie-Style Filament Desk Clock'],
]);
export function productSearchTitle(slug:string,name:string){
  return (productSearchNames.get(slug)??name.trim())+' | Thingly Bangladesh';
}
export function searchImage(value:string,origin=storeOrigin){
  const illustration=value.match(/^svg:(diffuser|hex-panels|ferrofluid|moon-lamp)$/);
  if(illustration)return origin+'/products/illustration-'+illustration[1]+'.png';
  if(!/^https:\/\/|^\/[^/\\]/i.test(value))return undefined;
  try{
    const url=new URL(value,origin);
    if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;
  }catch{ return undefined; }
}
export const intro='Shop ambient lamps, kinetic desk sculptures and everyday objects for your home or workspace. Thingly delivers across Bangladesh. Compare prices in taka, choose a variant and check availability before ordering.';
export const infoPages={
  '/about':{
    title:'About Thingly',
    description:'Thingly is an online store for ambient lighting, room decor and desk accessories in Bangladesh.',
    sections:[
      ['Our collection','Explore projection lamps, desk lighting and moving sculptures. Check each listing for dimensions, finishes and the options available to order.'],
      ['Shopping with us','Choose cash on delivery or submit a bKash payment for verification. Keep your order number for support and order tracking.'],
    ]
  },
  '/contact':{
    title:'Contact Thingly',
    description:'Ask about a product, check an order or get help with a delivery anywhere in Bangladesh.',
    sections:[
      ['Product advice','Tell us which product you are considering and what you need to know. Include the product link and the variant if there is one.'],
      ['Orders and returns','Email us from your checkout address. Include your order number and a short description of the issue. For a damaged item, include a photo if possible.'],
      ['Keep your details safe','Never send passwords, PINs, verification codes or payment credentials. Use the checkout form for payment details.'],
    ]
  },
  '/terms':{
    title:'Terms of sale',
    description:'How ordering, payment, delivery and returns work when you shop at Thingly.',
    sections:[
      ['Products and prices','Prices are in Bangladeshi taka (BDT). Check your selected variant, quantity, discount, delivery charge and total before submitting an order. Availability is checked at checkout.'],
      ['Payment and confirmation','Pay on delivery or follow the bKash instructions at checkout. Online payments are checked manually. Allow up to one hour for confirmation. An order number or invoice alone does not confirm payment.'],
      ['Shipping and returns','We deliver within Bangladesh. Enter an accurate delivery address and phone number. For changes, a cancellation or a return under our 30-day studio trial, contact us with your order number for instructions before sending items back.'],
      ['Invoices and tracking','Download your PDF after checkout. Sign in with the verified email used for the purchase to see your orders and invoices later.'],
    ]
  }
} as const;
export function infoPage(path:string){
  return Object.hasOwn(infoPages,path)?infoPages[path as keyof typeof infoPages]:undefined;
}
export const profiles=[
  {name:'Instagram',url:'https://www.instagram.com/thingly.bd/'},
  {name:'Facebook',url:'https://www.facebook.com/profile.php?id=61597179855289'}
];
export function contactEmail(value?:string){
  return value && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(value.trim())?value.trim():'concierge@thingly.store';
}
export type PublicItem={title:string;slug:string;basePrice:number;stock:number;images:string[];preorder?:boolean};
export function productAvailability(stock:number,preorder?:boolean){
  return 'https://schema.org/'+(stock<=0?'OutOfStock':preorder?'PreOrder':'InStock');
}
export function storeGraph(path:string,items:PublicItem[],email?:string,origin=storeOrigin){
  const org=origin+'/#organization';
  const site=origin+'/#website';
  const sameAs=profiles.map(p=>p.url);
  const page=infoPage(path);
  const graph:Record<string,unknown>[]=[
    {'@type':'Organization','@id':org,name:'Thingly',url:origin+'/',logo:origin+'/thingly-favicon-9b6e00c2.jpeg',
      description:infoPages['/about'].description,email:contactEmail(email),areaServed:{'@type':'Country',name:'Bangladesh'},
      contactPoint:{'@type':'ContactPoint',contactType:'customer support',email:contactEmail(email),url:origin+'/contact'},
      ...(sameAs.length?{sameAs}:{})},
    {'@type':'WebSite','@id':site,url:origin+'/',name:'Thingly',publisher:{'@id':org}},
    {'@type':path==='/about'?'AboutPage':path==='/contact'?'ContactPage':path==='/shop'?'CollectionPage':'WebPage',
      url:origin+path,name:page?.title??(path==='/'?homeTitle:'Shop Thingly'),isPartOf:{'@id':site},about:{'@id':org},
      ...(items.length?{mainEntity:{'@id':origin+path+'#products'}}:{})}
  ];
  if(items.length) graph.push({'@type':'ItemList','@id':origin+path+'#products',itemListElement:items.map((p,index)=>({
    '@type':'ListItem',position:index+1,item:{
      '@type':'Product','@id':origin+'/product/'+encodeURIComponent(p.slug)+'#product',name:p.title,
      url:origin+'/product/'+encodeURIComponent(p.slug),
      image:p.images.map(i=>searchImage(i,origin)).filter(Boolean),
      offers:{'@type':'Offer',url:origin+'/product/'+encodeURIComponent(p.slug),
        price:p.basePrice.toFixed(2),priceCurrency:'BDT',seller:{'@id':org},
        availability:productAvailability(p.stock,p.preorder)}
    }
  }))});
  return {'@context':'https://schema.org','@graph':graph};
}
