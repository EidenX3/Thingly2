const names=new Map([['page_view','PageView'],['view_item','ViewContent'],['add_to_cart','AddToCart'],['begin_checkout','InitiateCheckout'],['purchase','Purchase']]);

export const META_FRAME_QUERY = '__thingly_meta_frame';
export function isMetaPage(path: string) {
  return /^\/(?:shop|product\/[a-zA-Z0-9_-]+|checkout|about|contact|terms)?\/?$/.test(path) && !path.startsWith('//');
}

// Never forward the whole analytics payload, product titles, URLs or customer identifiers.
export function metaEvent(name:string,path:string,value?:unknown,eventID?:string){
  const event=names.get(name);
  if(!event||!isMetaPage(path))return null;
  if(name==='purchase'&&(!eventID||path!=='/checkout'))return null;
  const data=typeof value==='number'&&Number.isFinite(value)&&value>=0?{currency:'BDT',value}:{};
  return {event,data,eventID};
}
