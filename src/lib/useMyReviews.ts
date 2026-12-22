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
  async function remove(id: string) {
    if (!token) throw new Error('Sign in to delete your review.');
    const response = await fetch('/api/reviews/' + encodeURIComponent(id), {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Could not delete your review.');
    }
    setState(prev => prev?.token === token ? { ...prev, items: prev.items.filter(review => review.id !== id) } : prev);
  }
  return {items:current?.items??[],loading:!!token&&!current,error:current?.error,saved,remove};
}
