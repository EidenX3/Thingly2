import {ArrowUpRight,Mail} from 'lucide-react';
import {useStore} from '../context/StoreContext.tsx';
import {contactEmail,infoPage,profiles} from '../lib/store-info.ts';

export function InformationPage({path}:{path:string}){
  const {settings}=useStore();
  const page=infoPage(path)!;
  const email=contactEmail(settings.contactEmail);
  return <main className="mx-auto max-w-5xl px-5 py-12 sm:py-20">
    <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-indigo-600">Thingly / Customer care</p>
    <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">{page.title}</h1>
    <p className="mt-5 max-w-xl leading-relaxed text-gray-600">{page.description}</p>
    <div className="mt-10 grid gap-10 md:grid-cols-[1fr_18rem]">
      <div className="divide-y divide-gray-200 border-y border-gray-200">
        {page.sections.map(([title,text],i)=><section key={title} id={title==='Shipping and returns'?'shipping':undefined} className="flex gap-5 py-6">
          <span aria-hidden className="font-mono text-sm text-indigo-600">0{i+1}</span>
          <div><h2 className="font-display font-semibold">{title}</h2><p className="mt-2 text-sm leading-6 text-gray-600">{text}</p></div>
        </section>)}
      </div>
      <aside className="self-start rounded-2xl border border-gray-200 bg-white p-6">
        <Mail className="mb-5 text-indigo-600"/><h2 className="font-semibold">Email the team</h2>
        <a className="mt-2 block break-all text-sm text-indigo-600 underline" href={'mailto:'+email}>{email}</a>
        <div className="mt-6 border-t pt-3">{[...profiles,{name:'Track your order',url:'/track-order'}].map(link=>
          <a key={link.url} className="flex items-center justify-between py-2 text-sm hover:text-indigo-600" href={link.url}>{link.name}<ArrowUpRight size={16}/></a>)}</div>
      </aside>
    </div>
  </main>;
}
