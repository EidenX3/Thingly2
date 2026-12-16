import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { makeAnalyticsDateRange } from './business-analytics.ts';
import { AdvancedAnalyticsService, advancedModules, type AdvancedModule } from './advanced-analytics.ts';
import { comparisonDates, performanceReport, reportTable } from './business-export-reports.ts';
import type { Dataset } from './business-export-data.ts';
import { reportModules, type ReportModule } from '../src/lib/business-export-options.ts';
import type { AnalystEvidence, ReportDraft } from '../src/lib/analyst-types.ts';
import { AnalystFault } from './analyst-provider.ts';

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const modules=Object.keys(reportModules) as ReportModule[];
const dates={from:day,to:day,comparisonFrom:day.optional(),comparisonTo:day.optional()};
const query=z.strictObject({...dates,module:z.enum(modules),view:z.string().max(24).optional(),
  productId:z.string().regex(/^[\w-]{1,100}$/).optional(),categoryId:z.string().regex(/^[\w-]{1,100}$/).optional()});
const overview=z.strictObject(dates);
const draft=z.strictObject({...dates,modules:z.array(z.enum(modules)).min(1).max(modules.length)});
const map={website:'ga',inventory:'inventory',funnel:'funnel',discovery:'discovery'};
const views:Partial<Record<ReportModule,string[]>>={
  sales:['daily','weekly','monthly','products','categories','payments','statuses','peak'],profit:['trend','expenses'],customers:['acquisition','value','frequent'],
  marketing:['campaigns','sources','coupons'],inventory:['velocity','low','out','movements','restocks','adjustments'],
  delivery:['carriers','districts'],returns:['trend','reasons','products'],
  discovery:['terms','products','wishlist','options'],location:['districts','divisions','products'],
  products:['revenue','units','profit','stock','demand','views','returns'],website:['sources','channels','landing','pages','devices','geography','campaigns'],
};
const tool=(name:string,description:string,schema:z.ZodType)=>({type:'function',function:{name,description,parameters:z.toJSONSchema(schema)}});
export const analystTools=[
  tool('get_analytics','Read verified BI metrics for one module. Set both comparison dates to override the preceding equivalent period. Sales views: daily, weekly, monthly, products, categories, payments, statuses, peak. Profit: trend, expenses. Customers: acquisition, value, frequent. Products: revenue, units, profit, stock, demand, views, returns. Inventory: velocity, low, out, movements, restocks, adjustments. Marketing: campaigns, sources, coupons. Delivery: carriers, districts. Returns: trend, reasons, products. Discovery: terms, products, wishlist, options. Location: districts, divisions, products. Website: sources, channels, landing, pages, devices, geography, campaigns.',query),
  tool('get_business_overview','Read sales, profitability, customers, and delivery KPI comparisons for explicitly supplied inclusive Dhaka dates.',overview),
  tool('prepare_report','Prepare a report selection for review in the existing Export Centre. This never runs an export.',draft),
];

export function redactAnalystText(input:string) {
  return input.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[redacted key]')
    .replace(/\b(?:gsk_|sk-|AIza)[A-Za-z0-9_-]{12,}\b/g,'[redacted credential]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted email]')
    .replace(/(?:\+?88[ -]?)?01[3-9][ -]?(?:\d[ -]?){8}/g,'[redacted phone]')
    .replace(/\b(?:Bearer\s+[\w.=-]{12,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+)\b/gi,'[redacted credential]')
    .replace(/\b(?:password|api[ _-]?key|access[ _-]?token)\s*[:=]\s*[^\s,;]+/gi,'[redacted credential]');
}

export type AnalystActor={uid:string;role:string;permissions?:readonly string[]};
export function authorizeAnalyst(actor:AnalystActor) {
  if(actor.role!=='ADMIN'||!actor.permissions?.includes('view_analytics')) throw new AnalystFault('Analytics administrator permission required.',403);
}

function bounds(input:z.infer<typeof overview>) {
  const range=makeAnalyticsDateRange(input);
  if(input.comparisonFrom||input.comparisonTo) {
    if(!input.comparisonFrom||!input.comparisonTo) throw new Error('Supply both comparison dates.');
    const prior=makeAnalyticsDateRange({from:input.comparisonFrom,to:input.comparisonTo});
    range.previousStart=prior.start;range.previousEndExclusive=prior.endExclusive;
  }
  return range;
}

async function readModule(db:PrismaClient,input:z.infer<typeof query>,detailed=true):Promise<AnalystEvidence[]> {
  const {module}=input;
  const range=bounds(input);
  const previous=comparisonDates(range);
  const selection={mode:'performance' as const,format:'json' as const,from:range.fromDate,to:range.toDate,
    modules:[module],datasets:[],includeContact:false,includeBreakdowns:detailed,filters:{productId:input.productId,categoryId:input.categoryId}};
  let datasets:Dataset[];
  if((advancedModules as readonly string[]).includes(module)) {
    const advanced = module as AdvancedModule;
    const data=await new AdvancedAnalyticsService(db).get(advanced,range,{page:1,pageSize:8,view:input.view,
      productId:input.productId,categoryId:input.categoryId});
    datasets=[reportTable(reportModules[module]+' KPIs',data.definition,data.metrics),
      ...(detailed?[reportTable(reportModules[module]+' breakdown',data.definition,data.rows,undefined,{label:'label',value:'value'})]:[])];
  } else if(module==='website') {
    const { GA4Reporting, gaDimensions }=await import('./ga4-reporting.ts');
    const result=await new GA4Reporting(db).report(range,(input.view??'sources') as keyof typeof gaDimensions,1,8);
    datasets=result.report ? [reportTable('GA4 KPIs',result.report.definition,result.report.metrics),
      reportTable('GA4 breakdown',result.report.definition,result.report.rows,undefined,{label:'label',value:'value'})]
      : [reportTable('GA4 unavailable','Connect GA4 before requesting website traffic.',[])];
  } else if(module==='cart') {
    const {BusinessAnalyticsService}=await import('./business-analytics.ts');
    const core=new BusinessAnalyticsService(db);
    const read=await core.getCartFunnel(range);
    const prior=await core.getCartFunnel(makeAnalyticsDateRange(previous));
    datasets=[reportTable('Cart cohort',read.definition,[{metric:'Conversion rate %',current:read.cartToOrderConversionRate,previous:prior.cartToOrderConversionRate},
      {metric:'Abandoned carts in cohort',current:read.abandonedCarts,previous:prior.abandonedCarts}]),
      reportTable('Cart activity stages',read.definition,read.funnel,undefined,{label:'label',value:'events'})];
  } else if(module==='products') {
    const {BusinessAnalyticsService}=await import('./business-analytics.ts');
    const core=new BusinessAnalyticsService(db);
    if(input.view==='views'||input.view==='returns') {
      const data=await core.getProductEngagement(range,input.productId,input.categoryId);
      datasets=[reportTable('Product '+input.view,'Recognized order cohort and recorded product events.',data[input.view],
        undefined,{label:'name',value:input.view==='views'?'views':'returnRate'})];
    } else {
      const data=await core.getProducts(range,1,8,(input.view??'revenue') as Parameters<typeof core.getProducts>[3],input.categoryId,input.productId);
      datasets=[reportTable('Product ranking','Recognized sales and cart activity. Stock reflects the current catalog.',data.products.map((row)=>({
        productId:row.productId,productName:row.productName,stock:row.stock,unitsSold:row.unitsSold,cartAdds:row.cartAdds,
        revenueBDT:row.recognizedRevenue,grossProfitBDT:row.grossProfit,previousCartAdds:row.previous.cartAdds,
        previousRevenueBDT:row.previous.recognizedRevenue,conversionPercent:row.conversionRate,
      })),undefined,{label:'productName',value:input.view==='units'?'unitsSold':input.view==='stock'?'stock':input.view==='profit'?'grossProfitBDT':'revenueBDT',format:!input.view||['revenue','profit'].includes(input.view)?'money':undefined})];
    }
  } else {
    datasets=await performanceReport(db,selection,range,module);
    // Never send order identifiers or customer names. The customer-service rankings are anonymized.
    datasets=datasets.filter((table)=>table.title!=='Recent orders');
    const target:Record<string,string>={daily:'Daily sales',weekly:'Weekly sales',monthly:'Monthly sales',products:'Top selling products',
      categories:'Revenue by category',payments:'Sales by payment method',statuses:'Orders by status',peak:'Highest revenue days',
      trend:'Monthly profit and expenses',expenses:'Expenses by category',acquisition:'Customer acquisition',value:'Customer value rankings',frequent:'Frequent customers'};
    if(input.view) datasets=datasets.filter((table)=>table.columns[0]==='metric'||table.title===target[input.view!]);
  }
  const evidence:AnalystEvidence[]=[];
  for(const dataset of datasets.slice(0,6)) {
    const rows=[];
    for await(const page of dataset.batches()) {
      rows.push(...page.slice(0,12-rows.length).map((row)=>Object.fromEntries(Object.entries(row)
        .filter(([key])=>!['email','phone','customerName','address','orderNumber'].includes(key))
        .slice(0,12).map(([key,value])=>[key,typeof value==='string'?redactAnalystText(value).slice(0,125):value]))));
      if(rows.length>=12) break;
    }
    evidence.push({title:dataset.title,source:reportModules[module],from:range.fromDate,to:range.toDate,
      previousFrom:previous.from,previousTo:previous.to,definition:dataset.description.slice(0,650)+(rows.length===12?' Evidence preview limited to 12 rows.':''),
      rows,chart:dataset.chart,route:'/admin/business-intelligence/'+(map[module as keyof typeof map]??module)});
  }
  return evidence;
}

export async function runAnalystTool(db:PrismaClient,actor:AnalystActor,name:string,raw:string):Promise<{evidence?:AnalystEvidence[];draft?:ReportDraft}> {
  authorizeAnalyst(actor);
  if(raw.length>5000) throw new Error('Tool arguments exceed the limit.');
  const value:unknown=JSON.parse(raw);
  if(name==='get_analytics') {
    const input=query.parse(value);
    if(input.view&&!views[input.module]?.includes(input.view)) throw new Error('Unsupported report breakdown.');
    return {evidence:await readModule(db,input)};
  }
  if(name==='get_business_overview') {
    const input=overview.parse(value);
    // Each module already fans out to several queries. Avoid four concurrent bursts.
    const evidence:AnalystEvidence[]=[];
    for(const module of ['sales','profit','customers','delivery'] as const) {
      evidence.push(...await readModule(db,{...input,module},false));
    }
    return {evidence};
  }
  if(name==='prepare_report') {
    const input=draft.parse(value);
    const range=bounds(input);
    return {draft:{from:range.fromDate,to:range.toDate,comparison:comparisonDates(range),modules:[...new Set(input.modules)]}};
  }
  throw new Error('Tool is not approved.');
}
