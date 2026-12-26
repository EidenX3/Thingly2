import {useRef, useState} from 'react';
import {ArrowUpRight, Contrast, Menu, Moon, Search, ShoppingBasket, Sun, X} from 'lucide-react';
import {useStore} from '../context/StoreContext.tsx';
import {ThinglyLogo} from './ThinglyLogo.tsx';
import {SHIPPING_NOTICE, updateLegacyShippingCopy} from '../lib/shipping.ts';

export function Navbar(){
  const {settings,categories,cycleTheme,theme,setSearchOpen,setCartOpen,cartCount,navigate}=useStore();
  const menu=useRef<HTMLDialogElement>(null);
  const [closed,setClosed]=useState(()=>{try{return sessionStorage.getItem('hide_dispatch')==='yes'}catch{return false}});
  const Icon=theme==='light'?Sun:theme==='dark'?Moon:Contrast;
  const go=(url:string)=>{menu.current?.close();navigate(url)};
  const sections=[['/shop','Shop all'],['/about','Our story'],['/contact','Contact']];
  return <>
    {!closed && settings.announcementEnabled!==false &&
      <div className="dispatch" aria-label="Store announcement">
        <span>{updateLegacyShippingCopy(settings.announcementText?.trim()||'')||SHIPPING_NOTICE}</span>
        <button aria-label="Dismiss announcement" onClick={()=>{setClosed(true);try{sessionStorage.setItem('hide_dispatch','yes')}catch{/* private session */}}}><X size={15}/></button>
      </div>}
    <header className="mast">
      <button className="open-index" onClick={()=>menu.current?.showModal()} aria-label="Browse collections"><Menu/><span>Collections</span></button>
      <a className="brand" href="/" onClick={e=>{e.preventDefault();go('/')}} aria-label="Thingly home"><ThinglyLogo className="h-10"/></a>
      <nav>{sections.map(([url,label])=><a key={url} href={url} onClick={e=>{e.preventDefault();go(url)}}>{label}</a>)}</nav>
      <div className="tools">
        <button onClick={cycleTheme} aria-label={'Change theme. Current: '+theme} title={theme}><Icon size={20}/></button>
        <button onClick={()=>setSearchOpen(true)} aria-label="Search catalog"><Search size={21}/></button>
        <button className="basket" aria-label={'Shopping bag, '+cartCount+' items'} onClick={()=>setCartOpen(true)}><ShoppingBasket size={21}/>{cartCount}</button>
      </div>
    </header>
    <dialog className="index-menu" ref={menu} onClick={e=>{if(e.target===menu.current)menu.current.close()}}>
      <div><div className="index-head"><strong>Explore</strong><button aria-label="Close menu" onClick={()=>menu.current?.close()}><X/></button></div>
        {sections.map(([url,label])=><button key={url} onClick={()=>go(url)}>{label}<ArrowUpRight/></button>)}
        <h2>Collections</h2>
        {categories.map(c=><button key={c.id} onClick={()=>go('/shop?category='+c.slug)}><img alt="" src={c.coverImage}/>{c.name}<ArrowUpRight/></button>)}
      </div>
    </dialog>
  </>;
}
