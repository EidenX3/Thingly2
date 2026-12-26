import {ArrowUp,ArrowUpRight} from 'lucide-react';
import {useStore} from '../context/StoreContext.tsx';
import {contactEmail,profiles} from '../lib/store-info.ts';
import {SHIPPING_NOTICE} from '../lib/shipping.ts';

export function Footer(){
  const {settings,categories}=useStore();
  const email=contactEmail(settings.contactEmail);
  return <footer className="colophon">
    <div><div><img src="/thingly-logo-dark.svg" alt="Thingly" width="200"/>
      <a href={'mailto:'+email}>{email}</a><p>{SHIPPING_NOTICE}</p></div>
      <div><h2>Objects</h2><a href="/shop">All products</a>{categories.map(c=><a key={c.id} href={'/shop?category='+c.slug}>{c.name}</a>)}</div>
      <div><h2>Information</h2><a href="/about">Our story</a><a href="/contact">Get in touch</a><a href="/terms#shipping">Shipping & returns</a><a href="/terms">Terms of sale</a></div>
      <div><h2>Follow</h2>{profiles.map(p=><a key={p.url} href={p.url} rel="me">{p.name}<ArrowUpRight size={15}/></a>)}</div>
    </div>
    <section><span>© Thingly {new Date().getFullYear()} · Bangladesh</span><button onClick={()=>window.scrollTo(0,0)}>Back to top <ArrowUp size={17}/></button></section>
  </footer>
}
