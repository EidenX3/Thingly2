import type {Product, Review} from '../src/lib/types.ts';

export function maskedName(name:string) {
  const segments = Array.from(new Intl.Segmenter('bn',{granularity:'grapheme'}).segment(name.trim()), p=>p.segment);
  if(segments.length<3) return 'Anonymous';
  const length=segments.length>=7?2:1;
  return segments.slice(0,length).join('')+'***'+segments.slice(-length).join('');
}

export function publicReview(review: Review) {
  const {userId,anonymous, ...safe}=review;
  return {...safe,authorName:anonymous?maskedName(review.authorName):review.authorName};
}

export function publicProduct(product: Product) {
  const {costPerItem,...safe}=product;
  return safe;
}
