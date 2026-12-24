const names=new Map([['page_view','PageView'],['view_item','ViewContent'],['add_to_cart','AddToCart'],['begin_checkout','InitiateCheckout'],['purchase','Purchase']]);

// Never forward the whole analytics payload, product titles, URLs or customer identifiers.
export function metaEvent(name:string,path:string,value?:unknown,eventID?:string){
  const event=names.get(name);
  if(!event||!/^\/(?:shop|product\/[a-zA-Z0-9_-]+|checkout|about|contact|terms)?\/?$/.test(path))return null;
  if(name==='purchase'&&(!eventID||path!=='/checkout'))return null;
  const data=typeof value==='number'&&Number.isFinite(value)&&value>=0?{currency:'BDT',value}:{};
  return {event,data,eventID};
}

export function metaPixelUrl(pixel: string, origin: string, path: string, event: NonNullable<ReturnType<typeof metaEvent>>) {
  const url = new URL('https://www.facebook.com/tr/');
  url.searchParams.set('id', pixel);
  url.searchParams.set('ev', event.event);
  url.searchParams.set('dl', origin + path);
  url.searchParams.set('noscript', '1');
  url.searchParams.set('eid', event.eventID || crypto.randomUUID());
  for (const [key, value] of Object.entries(event.data)) url.searchParams.set(`cd[${key}]`, String(value));
  return url.href;
}
