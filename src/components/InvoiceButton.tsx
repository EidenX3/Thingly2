import { useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { fetchReadWithRetry } from '../lib/retry-read.ts';

export function InvoiceButton({orderNumber}:{orderNumber:string}) {
  const {authToken,toast}=useStore();
  const [busy,setBusy]=useState(false);
  async function download(){
    setBusy(true);
    try {
      const res=await fetchReadWithRetry('/api/orders/invoice?'+new URLSearchParams({orderNumber}),{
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
  const Icon = busy ? LoaderCircle : Download;
  return (
    <button
      type="button"
      onClick={download}
      disabled={busy}
      aria-busy={busy}
      className="inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-gray-200 bg-white px-2.5 text-xs font-semibold text-[#4F46E5] transition-colors hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:opacity-60"
    >
      <Icon size={13} aria-hidden="true" className={busy ? 'motion-safe:animate-spin' : undefined} />
      {busy ? 'Preparing…' : 'Download invoice'}
    </button>
  );
}
