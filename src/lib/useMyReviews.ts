import {useEffect,useState} from 'react';
import type {Review} from './types.ts';
import {fetchReadWithRetry} from './retry-read.ts';

type PersonalReview = Review & { productTitle?: string };

export function useMyReviews(token?:string|null) {
  const [state,setState]=useState<{token:string;items:PersonalReview[];error?:boolean}>();
  useEffect(()=>{
    if(!token){setState(undefined);return;}
    const controller=new AbortController();
    fetchReadWithRetry('/api/account/reviews',{headers:{Authorization:'Bearer '+token},signal:controller.signal})
      .then(async response=>{
        if(!response.ok) throw new Error();
        const {reviews}=await response.json();
        if(!controller.signal.aborted)setState({token,items:reviews});
      }).catch(()=>{if(!controller.signal.aborted)setState({token,items:[],error:true});});
    return ()=>controller.abort();
  },[token]);
  const current=state?.token===token?state:undefined;
  function saved(review:Review) {
    setState(prev => {
      if (!prev || prev.token !== token) return prev;
      const previous = prev.items.find(item => item.productId === review.productId);
      return {
        ...prev,
        items: previous
          ? prev.items.map(item => item === previous ? { ...item, ...review } : item)
          : [review, ...prev.items],
      };
    });
  }
  return {items:current?.items??[],loading:!!token&&!current,error:current?.error,saved};
}
