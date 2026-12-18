import {useEffect,useState} from 'react';
import type {Review} from './types.ts';

export function useMyReviews(token?:string|null) {
  const [state,setState]=useState<{token:string;items:Review[];error?:boolean}>();
  useEffect(()=>{
    if(!token){setState(undefined);return;}
    const controller=new AbortController();
    fetch('/api/account/reviews',{headers:{Authorization:'Bearer '+token},signal:controller.signal})
      .then(async response=>{
        if(!response.ok) throw new Error();
        const {reviews}=await response.json();
        if(!controller.signal.aborted)setState({token,items:reviews});
      }).catch(()=>{if(!controller.signal.aborted)setState({token,items:[],error:true});});
    return ()=>controller.abort();
  },[token]);
  const current=state?.token===token?state:undefined;
  function saved(review:Review) {
    setState(prev=>prev&&prev.token===token?{...prev,items:[review,...prev.items.filter(item=>item.productId!==review.productId)]}:prev);
  }
  return {items:current?.items??[],loading:!!token&&!current,error:current?.error,saved};
}
