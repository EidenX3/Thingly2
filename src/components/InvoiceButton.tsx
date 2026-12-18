import { useState } from 'react';
import { Download } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';

export function InvoiceButton({orderNumber}:{orderNumber:string}) {
  const {authToken,toast}=useStore();
  const [busy,setBusy]=useState(false);
  async function download(){
    setBusy(true);
    try {
      const res=await fetch('/api/orders/invoice?'+new URLSearchParams({orderNumber}),{
        headers:authToken?{Authorization:'Bearer '+authToken}:{},cache:'no-store'
      });
      if(!res.ok || !res.headers.get('content-type')?.startsWith('application/pdf')){
        toast([401,403].includes(res.status)?'Sign in with the verified email used at checkout to download this invoice.':'Invoice unavailable. Please try again.');
        return;
      }
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await res.blob());
      link.download='Thingly-'+orderNumber+'.pdf';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    } catch {toast('Unable to download invoice. Check your connection.');}
    finally {setBusy(false);}
  }
  return <button type="button" onClick={download} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60">
    <Download size={16}/>{busy?'Preparing invoice…':'Download invoice (PDF)'}
  </button>;
}
