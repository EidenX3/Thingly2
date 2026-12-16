import { useStore } from '../context/StoreContext.tsx';

export function GoogleSignIn({busy,setBusy,setError,checkout=false}:{
  busy:boolean;setBusy:(value:boolean)=>void;setError:(value:string|null)=>void;checkout?:boolean;
}) {
  const {loginWithGoogle,navigate}=useStore();
  async function login(){
    setError(null);
    setBusy(true);
    try {
      const user=await loginWithGoogle();
      if(!checkout&&user.role==='ADMIN') navigate('/admin');
    } catch(error) {
      setError(error instanceof Error?error.message:'Google sign-in failed.');
    } finally {setBusy(false);}
  }
  return <>
    <button type="button" disabled={busy} onClick={()=>void login()} className="flex w-full items-center justify-center gap-3 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
        <path fill="#4285F4" d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.909c1.702-1.567 2.683-3.875 2.683-6.614"/>
        <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.957-2.181l-2.909-2.258c-.806.54-1.837.859-3.048.859-2.344 0-4.328-1.583-5.036-3.71H.957v2.332A9 9 0 0 0 9 18"/>
        <path fill="#FBBC05" d="M3.964 10.71a5.41 5.41 0 0 1 0-3.42V4.958H.957a9 9 0 0 0 0 8.084z"/>
        <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.346l2.582-2.581C13.464.892 11.426 0 9 0A9 9 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58"/>
      </svg>
      Continue with Google
    </button>
    <p className="my-3 text-center text-xs text-gray-500">or use email</p>
  </>;
}
