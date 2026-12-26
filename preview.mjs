import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const app = express();
const root = fileURLToPath(new URL('./dist/', import.meta.url));
app.use(helmet({contentSecurityPolicy:{useDefaults:false,directives:{
  defaultSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:','blob:','https:'],
  mediaSrc:["'self'",'blob:','https:'],objectSrc:["'none'"],frameAncestors:["'none'"],
  baseUri:["'none'"],formAction:["'none'"]
}}}));
app.use((req,res,next)=>{
  res.set('X-Robots-Tag','noindex, nofollow');
  if (!['GET','HEAD'].includes(req.method)) return res.sendStatus(405);
  next();
});
// One fixed anonymous source. No forwarding of browser cookies, query parameters or headers.
let cached, expires=0, pending;
async function catalog(){
  const response=await fetch('https://www.thingly.store/api/storefront',{redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new Error('Catalog unavailable');
  const data=await response.json();
  if(!Array.isArray(data.products)) throw new Error('Invalid catalog');
  cached=data;
  expires=Date.now()+60000;
}
app.get('/api/storefront',async (_req,res)=>{
  try {
    if(Date.now()>=expires) await (pending ??= catalog().finally(()=>{pending=undefined}));
    res.json(cached);
  } catch {res.status(503).json({error:'Catalog unavailable'});}
});
app.get('/api/meta/config',(_req,res)=>res.json({enabled:false}));
app.use(['/api','/admin','/account','/order','/track-order','/auth'],(_req,res)=>res.sendStatus(404));
app.get('/robots.txt',(_req,res)=>res.type('text').send('User-agent: *\nDisallow: /\n'));
app.use(express.static(root,{index:false}));
app.get('*',(req,res)=>path.extname(req.path)?res.sendStatus(404):res.sendFile(path.join(root,'index.html')));
app.listen(Number(process.env.PORT||3000),'0.0.0.0');
