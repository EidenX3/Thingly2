import {randomUUID} from 'node:crypto';
import {Prisma,type PrismaClient} from '@prisma/client';
import type {Express,NextFunction,Request,RequestHandler,Response} from 'express';
import {z} from 'zod';
import {analystSettings,analystUsage,answerAnalyst,getAnalystSettings,groqProvider,saveAnalystSettings,storedTurns,testAnalyst} from './analyst-service.ts';
import {AnalystFault} from './analyst-provider.ts';
import {authorizeAnalyst,redactAnalystText,type AnalystActor} from './analyst-tools.ts';
import {makeAnalyticsDateRange} from './business-analytics.ts';
import {executiveSummary,performanceReport} from './business-export-reports.ts';
import {validateBody,validateParams} from './validation.ts';

const idSchema=z.object({id:z.string().regex(/^[a-z0-9]{10,50}$/i)});
const title=z.string().trim().min(1).max(100);
const prompt=z.object({question:z.string().trim().min(1).max(1800)});
const period=z.object({from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)});
type Wrap=(handler:(req:Request,res:Response,next:NextFunction)=>Promise<void>)=>RequestHandler;

export function registerAnalyst(app:Express,db:()=>PrismaClient,admin:RequestHandler,limit:RequestHandler,wrap:Wrap) {
  const base='/api/admin/analyst';
  app.use(base,admin,(_req,res,next)=>{res.setHeader('Cache-Control','private, no-store');next();});
  const who=(req:Request)=>(req as Request & {authUser:AnalystActor}).authUser;
  const settingsOnly=(req:Request)=>{if(!who(req).permissions?.includes('manage_settings')) throw new AnalystFault('Settings permission required.',403);};
  const endpoint=(handler:(req:Request,res:Response)=>Promise<void>)=>wrap(async(req,res)=>{
    try {await handler(req,res);}
    catch(err) {
      if(err instanceof AnalystFault) {
        if(res.destroyed) return;
        if(err.retryAt) res.setHeader('Retry-After',Math.max(1,Math.ceil((err.retryAt.getTime()-Date.now())/1000)));
        res.status(err.status).json({error:err.message,retryAt:err.retryAt});return;
      }
      if(err instanceof z.ZodError) {res.status(400).json({error:'Invalid analyst parameters.'});return;}
      throw err;
    }
  });
  const ownerQuery=(req:Request)=>({id:req.params.id,ownerId:who(req).uid});
  const cutoff=(days:number)=>new Date(Date.now()-days*86400000);

  app.get(base+'/status',endpoint(async(req,res)=>{
    const settings=await getAnalystSettings(db());
    res.json({provider:'Groq',model:settings.model,enabled:settings.enabled,configured:Boolean(process.env.GROQ_API_KEY?.trim()),
      canConfigure:who(req).permissions?.includes('manage_settings')??false});
  }));
  app.get(base+'/config',endpoint(async(req,res)=>{
    settingsOnly(req);res.json({settings:await getAnalystSettings(db()),usage:await analystUsage(db())});
  }));
  app.put(base+'/config',validateBody(analystSettings),endpoint(async(req,res)=>{
    settingsOnly(req);await saveAnalystSettings(db(),analystSettings.parse(req.body),who(req));res.json({ok:true});
  }));
  app.post(base+'/test',limit,endpoint(async(req,res)=>{
    settingsOnly(req);
    const settings=await getAnalystSettings(db());
    await testAnalyst(db(),settings,groqProvider(settings),AbortSignal.timeout(settings.timeoutSeconds*1000));
    res.json({ok:true,model:settings.model});
  }));
  app.get(base+'/conversations',endpoint(async(req,res)=>{
    const {retentionDays}=await getAnalystSettings(db());
    await db().analystConversation.deleteMany({where:{updatedAt:{lt:cutoff(retentionDays)},OR:[{busyUntil:null},{busyUntil:{lt:new Date()}}]}});
    const search=typeof req.query.search==='string'?req.query.search.trim().slice(0,100):'';
    res.json(await db().analystConversation.findMany({where:{ownerId:who(req).uid,...(search?{title:{contains:search}}:{})},
      orderBy:{updatedAt:'desc'},take:60,select:{id:true,title:true,updatedAt:true}}));
  }));
  app.post(base+'/conversations',limit,endpoint(async(req,res)=>{
    res.status(201).json(await db().analystConversation.create({data:{ownerId:who(req).uid,title:'New conversation',turns:[]},select:{id:true,title:true,updatedAt:true}}));
  }));
  app.get(base+'/conversations/:id',validateParams(idSchema),endpoint(async(req,res)=>{
    const settings=await getAnalystSettings(db());
    const row=await db().analystConversation.findFirst({where:{...ownerQuery(req),updatedAt:{gte:cutoff(settings.retentionDays)}},select:{id:true,title:true,turns:true}});
    if(!row) throw new AnalystFault('Conversation not found.',404);
    res.json(row);
  }));
  app.patch(base+'/conversations/:id',validateParams(idSchema),validateBody(z.object({title})),endpoint(async(req,res)=>{
    const changed=await db().analystConversation.updateMany({where:ownerQuery(req),data:{title:redactAnalystText(title.parse(req.body.title))}});
    if(!changed.count) throw new AnalystFault('Conversation not found.',404);
    res.sendStatus(204);
  }));
  app.delete(base+'/conversations/:id',validateParams(idSchema),endpoint(async(req,res)=>{
    await db().analystConversation.deleteMany({where:ownerQuery(req)});res.sendStatus(204);
  }));
  app.post(base+'/conversations/:id/clear',validateParams(idSchema),endpoint(async(req,res)=>{
    const changed=await db().analystConversation.updateMany({where:ownerQuery(req),data:{turns:[],lease:null,busyUntil:null}});
    if(!changed.count) throw new AnalystFault('Conversation not found.',404);
    res.sendStatus(204);
  }));
  app.post(base+'/conversations/:id/ask',limit,validateParams(idSchema),validateBody(prompt),endpoint(async(req,res)=>{
    const database=db();
    const actor=who(req);
    const settings=await getAnalystSettings(database);
    if(!settings.enabled) throw new AnalystFault('AI Business Analyst is disabled. Enable it in AI Configuration after adding a Groq key.',409);
    const provider=groqProvider(settings);
    const lease=randomUUID();
    const where={...ownerQuery(req),updatedAt:{gte:cutoff(settings.retentionDays)}};
    const current=await database.analystConversation.findFirst({where});
    if(!current) throw new AnalystFault('Conversation not found.',404);
    const busy=await database.analystConversation.updateMany({where:{...where,OR:[{busyUntil:null},{busyUntil:{lt:new Date()}}]},
      data:{lease,busyUntil:new Date(Date.now()+(settings.timeoutSeconds+20)*1000)}});
    if(!busy.count) throw new AnalystFault('Another answer is being generated.',409);
    const abort=new AbortController();
    const stop=()=>abort.abort();
    res.once('close',stop);
    const signal=AbortSignal.any([AbortSignal.timeout(settings.timeoutSeconds*1000),abort.signal]);
    try {
      await database.auditLog.create({data:{actorUserId:actor.uid,action:'ANALYST_REQUEST',entityType:'analyst_conversation',entityId:current.id}});
      const turns=storedTurns(current.turns);
      const turn=await answerAnalyst(database,actor,settings,provider,prompt.parse(req.body).question,turns,signal);
      if(signal.aborted) throw new AnalystFault('Generation stopped or timed out.',408);
      const access=await database.user.findUnique({where:{id:actor.uid},select:{role:true,accountStatus:true,adminPermissions:{select:{permission:true}}}});
      if(access?.accountStatus!=='ACTIVE') throw new AnalystFault('Analyst access is no longer active.',403);
      authorizeAnalyst({uid:actor.uid,role:access.role,permissions:access.adminPermissions.map(({permission})=>permission)});
      const saved=await database.analystConversation.updateMany({where:{...ownerQuery(req),lease},data:{
        turns:[...turns,turn].slice(-16) as unknown as Prisma.InputJsonValue,
      }});
      if(!saved.count) throw new AnalystFault('This conversation was cleared or deleted.',409);
      res.json(turn);
    } catch(err) {
      if(signal.aborted) throw new AnalystFault('Generation stopped or timed out.',408);
      throw err;
    } finally {
      res.off('close',stop);
      await database.analystConversation.updateMany({where:{...ownerQuery(req),lease},data:{lease:null,busyUntil:null}});
    }
  }));
  app.post(base+'/insights',limit,validateBody(period),endpoint(async(req,res)=>{
    const input=period.parse(req.body);
    let range;
    try {range=makeAnalyticsDateRange(input);} catch {throw new AnalystFault('Choose a valid reporting period of up to 366 days.',400);}
    const tables=[];
    for(const module of ['sales','profit','products','customers','inventory','delivery','returns','marketing','location'] as const) {
      const result=await performanceReport(db(),{...input,mode:'performance',format:'json',modules:[module],datasets:[],includeContact:false,includeBreakdowns:true},range,module);
      tables.push(...result);
    }
    const summary=await executiveSummary(tables);
    const output=[];
    for(const table of summary) for await(const rows of table.batches()) output.push({title:table.title,definition:table.description,rows});
    res.json({from:range.fromDate,to:range.toDate,comparisonFrom:range.previousStart,comparisonUntil:range.previousEndExclusive,reports:output});
  }));
}
