import type {Express} from 'express';
import {rateLimit} from 'express-rate-limit';
import type {PrismaClient} from '@prisma/client';
import {z} from 'zod';
import {catalogTools} from '../src/lib/catalog-tools.ts';
import {storeOrigin} from '../src/lib/store-info.ts';

const protocolVersion='2025-06-18';
const serverInfo={name:'store.thingly/catalog',version:'1.0.0',title:'Thingly product catalog'};
const capabilities={tools:{listChanged:false}};
export const serverCard={
  $schema:'https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json',
  version:'1.0',name:serverInfo.name,description:'Read-only public product catalog for Thingly Bangladesh.',
  protocolVersion,serverInfo,capabilities,websiteUrl:storeOrigin,
  endpoint:storeOrigin+'/mcp',transport:{type:'streamable-http',endpoint:storeOrigin+'/mcp'},
  remotes:[{type:'streamable-http',url:storeOrigin+'/mcp'}],tools:catalogTools,
};
export const visible={status:'ACTIVE',category:{status:'ACTIVE'}} as const;
const args=z.discriminatedUnion('name',[
  z.object({name:z.literal('search_products'),arguments:z.strictObject({query:z.string().trim().max(80).optional()}).default({})}),
  z.object({name:z.literal('get_product'),arguments:z.strictObject({slug:z.string().trim().min(1).max(191)})})
]);
const rpc=z.object({jsonrpc:z.literal('2.0'),id:z.union([z.string().max(200),z.number().int()]).optional(),method:z.string().max(100),params:z.record(z.string(),z.unknown()).optional()});
export async function catalogCall(db:PrismaClient,input:z.infer<typeof args>){
  const slug=input.name==='get_product'?input.arguments.slug:undefined;
  const query=input.name==='search_products'?input.arguments.query?.replace(/[\\%_]/g,c=>'\\'+c):undefined;
  const rows=await db.product.findMany({where:{...visible,...(slug?{slug}:{}),
    ...(query?{OR:[{name:{contains:query}},{category:{name:{contains:query}}},{sku:{contains:query}}]}:{})},
    select:{slug:true,name:true,price:true,stock:true,preorder:true,sku:true,category:{select:{name:true}},
      description:!!slug,variants:slug?{select:{name:true,price:true,stock:true,sku:true},orderBy:{sortOrder:'asc'}}:false},
    orderBy:[{createdAt:'desc'},{id:'asc'}],take:slug?1:12});
  return rows.map(p=>({slug:p.slug,name:p.name,sku:p.sku,category:p.category.name,currency:'BDT',
    price:p.price.toFixed(2),available:p.stock>0,preorder:p.preorder,url:storeOrigin+'/product/'+encodeURIComponent(p.slug),
    ...(slug?{description:p.description,variants:p.variants?.map(v=>({name:v.name,sku:v.sku,price:v.price.toFixed(2),available:v.stock>0}))}:{})}));
}

export function registerServerCard(app:Express){
  app.all('/.well-known/mcp/server-card.json',(req,res)=>{
    res.set({'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, HEAD, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'public, max-age=3600'});
    if(req.method==='OPTIONS')return res.sendStatus(204);
    if(!['GET','HEAD'].includes(req.method))return res.sendStatus(405);
    res.json(serverCard);
  });
}
export function registerCatalogAgent(app:Express,getDb:()=>PrismaClient){
  app.get('/mcp',(_req,res)=>res.set('Allow','POST').sendStatus(405));
  app.post('/mcp',rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false}),async(req,res)=>{
    const request=rpc.safeParse(req.body);
    const id=request.success?request.data.id:null;
    const fail=(code:number,message:string,status=200)=>res.status(status).json({jsonrpc:'2.0',id:id??null,error:{code,message}});
    if(!request.success)return fail(-32600,'Invalid request',400);
    const {method,params}=request.data;
    if(id===undefined)return res.status(202).end();
    const ok=(result:unknown)=>res.json({jsonrpc:'2.0',id,result});
    if(method==='initialize')return ok({protocolVersion,serverInfo,capabilities});
    if(method==='ping')return ok({});
    if(method==='tools/list')return ok({tools:catalogTools});
    if(method!=='tools/call')return fail(-32601,'Method not found');
    const parsed=args.safeParse(params);
    if(!parsed.success)return fail(-32602,'Invalid tool name or arguments');
    try {
      const items=await catalogCall(getDb(),parsed.data);
      const single=parsed.data.name==='get_product';
      return ok({content:[{type:'text',text:JSON.stringify(single?(items[0]??{error:'Product not found'}):items)}],isError:single&&!items.length});
    }catch{return fail(-32603,'Catalog temporarily unavailable',503);}
  });
}
