import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { multiFactor, TotpMultiFactorGenerator, type TotpSecret } from 'firebase/auth';
import { requireFirebaseAuth } from '../../lib/firebase.ts';

export function Authenticator(){
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [secret,setSecret]=useState<TotpSecret>();
  const [code,setCode]=useState('');
  const [message,setMessage]=useState('');
  function close(){setSecret(undefined);setCode('');setMessage('');setOpen(false);}
  async function enroll(){
    const user=requireFirebaseAuth().currentUser;
    if(!user || busy) return;
    setBusy(true);
    try{
      const factors=multiFactor(user);
      if(factors.enrolledFactors.some(f=>f.factorId==='totp')){
        setMessage('An authenticator is already connected.');return;
      }
      if(!secret){
        setSecret(await TotpMultiFactorGenerator.generateSecret(await factors.getSession()));
        setMessage('');
      }else{
        await factors.enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret,code),'Thingly Admin');
        setSecret(undefined);setCode('');
        setMessage('Authenticator connected. Use it on your next sign-in.');
      }
    }catch(e){
      setMessage((e as {code?:string}).code==='auth/requires-recent-login'?'Sign out and sign back in before enrolling.':secret?'Check the code or restart setup.':'Check that Firebase Identity Platform and authenticator enrollment are enabled, then sign in again.');
    }finally{setBusy(false);}
  }
  return <>
    <button title="Administrator security" aria-label="Administrator security" className="p-2 hover:bg-indigo-50 rounded-lg" onClick={()=>setOpen(true)}><ShieldCheck size={19}/></button>
    {open && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/40 px-4">
      <section role="dialog" aria-modal="true" aria-label="Administrator security" className="max-w-md w-full bg-white rounded-2xl p-6 space-y-4 shadow-xl">
        <h2 className="font-bold text-lg">Administrator security</h2>
        <p className="text-sm">Use an authenticator app as a second step at sign-in. Keep access to the app or you will need help recovering your account.</p>
        {secret && <><p>Enter this private setup key in your authenticator app. Never share it.</p>
          <code className="block break-all p-2 bg-gray-100">{secret.secretKey}</code>
          <input aria-label="Authenticator code" className="border rounded-lg p-3 w-full" autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder="Six-digit code" value={code} onChange={e=>setCode(e.target.value)}/></>}
        <p role="status" className="text-sm">{message}</p>
        <div className="flex justify-end gap-4"><button disabled={busy} onClick={close}>Close</button>
          <button className="rounded-lg bg-indigo-600 text-white px-4 py-2" disabled={busy} onClick={enroll}>{secret?'Verify code':'Set up authenticator'}</button></div>
      </section>
    </div>}
  </>;
}
