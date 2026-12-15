import type { PrismaClient } from '@prisma/client';
import { AdvancedAnalyticsService, type AdvancedModule } from './advanced-analytics.ts';
import { AnalyticsServiceError, BusinessAnalyticsService, makeAnalyticsDateRange, percentChange, type AnalyticsDateRange } from './business-analytics.ts';
import { exportCell, type Dataset } from './business-export-data.ts';
import { GA4Reporting, gaDimensions } from './ga4-reporting.ts';
import { StoreRepository } from './store-repository.ts';
import { reportModules, type ExportSelection, type ReportModule } from '../src/lib/business-export-options.ts';
import { salesBuckets } from '../src/lib/business-report-dates.ts';

const titles = { sources: 'Traffic sources', channels: 'Acquisition channels', landing: 'Landing pages',
  pages: 'Popular pages', devices: 'Devices', geography: 'Countries', campaigns: 'Campaign traffic' };
const advancedViews: Record<AdvancedModule, [string, string][]> = {
  funnel: [['', 'Ordered funnel']],
  marketing: [['campaigns', 'Campaign performance'], ['sources', 'Campaign sources'], ['coupons', 'Coupon usage']],
  inventory: [['velocity', 'Inventory velocity'], ['stock', 'Stock levels'], ['low', 'Low stock'], ['out', 'Out of stock'], ['movements', 'Stock movements']],
  delivery: [['carriers', 'Courier performance'], ['districts', 'Delivery by district']],
  discovery: [['terms', 'Search terms'], ['products', 'Search product interest'], ['wishlist', 'Wishlist'], ['options', 'Product options']],
  returns: [['trend', 'Cancellation and return trend'], ['reasons', 'Return and cancellation reasons'], ['products', 'Returned products']],
  location: [['districts', 'District performance'], ['divisions', 'Division performance'], ['products', 'Products by district']],
};

export function reportTable(title: string, description: string, input: readonly object[], columns?: string[], chart?: Dataset['chart']): Dataset {
  return {
    title, description, chart, columns: columns ?? [...new Set(input.flatMap(Object.keys))],
    async *batches() { yield input.map((row) => Object.fromEntries(Object.entries(row).map(([key,value]) => [key,exportCell(value)]))); },
  };
}

export const metricColumns = ['metric','selectedPeriod','previousPeriod','absoluteChange','changePercent','unit'];
const label = (key: string) => key[0].toUpperCase() + key.slice(1).replace(/[A-Z]/g, (part) => ' ' + part.toLowerCase());
const numeric = (value: unknown) => typeof value === 'number' ? value : null;
function unitFor(name: string) {
  if (/percent|rate/i.test(name)) return '%';
  if (/revenue|payment|refund|profit|value|sales|expense|product cost|spending/i.test(name)) return 'BDT';
  return '';
}
function comparisons(current: object, previous: object) {
  return Object.entries(current).filter(([,value]) => value === null || typeof value === 'number').map(([key,value]) => {
    const before = numeric((previous as Record<string, unknown>)[key]);
    const after = numeric(value);
    return { metric: label(key), selectedPeriod: after, previousPeriod: before, absoluteChange: before === null || after === null ? null : after-before,
      changePercent: before === null || after === null ? null : percentChange(after,before), unit: unitFor(label(key)) };
  });
}
function headline(selection: ExportSelection, module: ReportModule, explanation: string, rows: Omit<ReturnType<typeof comparisons>[number],'absoluteChange'>[]) {
  const names = selection.metrics?.[module];
  return reportTable(reportModules[module] + ' KPIs', explanation,
    (names ? rows.filter((row) => names.includes(row.metric.replace(/ \(threshold \d+\)$/, ''))) : rows).map((row) => ({...row,
      absoluteChange: row.selectedPeriod === null || row.previousPeriod === null ? null : row.selectedPeriod-row.previousPeriod,
    })), metricColumns);
}

export function comparisonDates(range: AnalyticsDateRange) {
  const dhaka = (time: number) => new Date(time + 21600000).toISOString().slice(0, 10);
  return { from: dhaka(range.previousStart.getTime()), to: dhaka(range.previousEndExclusive.getTime() - 1) };
}

export async function executiveSummary(sections: Dataset[]): Promise<Dataset[]> {
  const metricNames = new Set(['Gross revenue','Net revenue','Confirmed payments','Delivered COD sales','Total orders','Completed orders',
    'Average order value','Gross profit','Estimated net profit','Recorded expenses','Active customers','New customers','Returning customers',
    'Active carts','Abandoned carts','Conversion rate','Delivery success','Return rate','Cancellation rate','Units sold']);
  const rows = [];
  const insights: { metric: string; observation: string }[] = [];
  for (const table of sections) {
    if (['Most added-to-cart products','District performance','Expenses by category'].includes(table.title)) {
      for await (const page of table.batches()) {
        if (table.title==='Most added-to-cart products') {
          const rising=page.filter((row) => Number(row.cartAdds)>Number(row.previousCartAdds)).slice(0,3);
          for (const row of rising) insights.push({metric:'Rising product interest',observation:String(row.name)+' recorded '+(Number(row.cartAdds)-Number(row.previousCartAdds))+' more cart additions.'});
        } else if (table.title==='District performance') {
          const leaders=page.filter((row) => Number(row.revenue)>0).sort((a,b) => Number(b.revenue)-Number(a.revenue)).slice(0,3);
          for (const row of leaders) insights.push({metric:'District revenue',observation:String(row.label)+' recorded BDT '+Number(row.revenue).toLocaleString('en-BD',{maximumFractionDigits:2})+' in the selected period.'});
        } else {
          for (const row of page.filter((row) => typeof row.comparisonAmount==='number' && Number(row.amount)>row.comparisonAmount).slice(0,4)) {
            insights.push({metric:'Higher recorded expense',observation:String(row.name)+' increased by BDT '+(Number(row.amount)-Number(row.comparisonAmount)).toLocaleString('en-BD',{maximumFractionDigits:2})+'.'});
          }
        }
      }
    }
    if (table.columns[0] !== 'metric') continue;
    for await (const page of table.batches()) {
      for (const row of page) {
        const name = String(row.metric);
        if (metricNames.has(name)) rows.push(row);
        if (['Net revenue','Returning customers','Retention rate','Cancellation rate','Recorded expenses','Low stock products'].some((key) => name.startsWith(key))) {
          if (typeof row.selectedPeriod !== 'number') continue;
          if (name.startsWith('Low stock products')) {
            if (row.selectedPeriod > 0) insights.push({metric:name,observation:row.selectedPeriod + ' products are at or below the configured low-stock threshold.'});
          } else if (typeof row.absoluteChange === 'number') {
            const delta = row.absoluteChange;
            const comparison = delta === 0 ? 'Unchanged' : delta > 0 ? 'Increased' : 'Decreased';
            insights.push({metric:name,observation:comparison + (delta ? ' by ' + Math.abs(delta).toLocaleString('en-BD',{maximumFractionDigits:2}) + (row.unit === '%' ? ' percentage points' : row.unit ? ' ' + row.unit : '') : '') + ' compared with the selected comparison period.'});
          }
        }
      }
    }
  }
  return [reportTable('Executive Summary','KPIs come from the selected analytics modules. Missing comparisons and estimated profit retain their original meaning.',rows,metricColumns),
    reportTable('Business Insights','Deterministic observations from report KPIs.',insights,['metric','observation'])];
}

export async function performanceReport(db: PrismaClient, selection: ExportSelection, range: AnalyticsDateRange, module: ReportModule): Promise<Dataset[]> {
  const core = new BusinessAnalyticsService(db);
  const detailed = selection.includeBreakdowns;
  if (module === 'sales') {
    const data = await core.getSales(range);
    return [
      headline(selection,module,'Revenue, order cohorts and refunds follow the sales dashboard.',comparisons(data.current,data.previous)),
      ...(detailed ? [
        ...(['daily','weekly','monthly','yearly'] as const).map((interval) => reportTable(label(interval)+' sales',
          'Recognized order-date totals within the selected period.',salesBuckets(data.daily,interval),['date','orders','netRevenue'],{label:'date',value:'netRevenue',format:'money'})),
        reportTable('Highest revenue days','Top 25 recognized sales dates.',[...data.daily].sort((a,b) => b.netRevenue-a.netRevenue).slice(0,25),['date','orders','netRevenue']),
        reportTable('Top selling products','Top 10 products from the sales dashboard.',data.topProducts,['productId','productName','units','grossSales','netSales'],{label:'productName',value:'netSales',format:'money'}),
        reportTable('Sales by payment method','Recognized orders by method.',data.paymentMethods,['method','orders','netRevenue']),
        reportTable('Revenue by category','Recognized product sales by category.',data.categories,['categoryId','categoryName','netSales']),
        reportTable('Variant sales','Top 25 recognized product variants from order item snapshots.',data.variants,['productName','variantName','sku','units']),
        reportTable('Orders by status','Order-date cohort by current status.',data.orderStatuses,['status','orders','recognizedRevenue']),
        reportTable('Recent orders','Latest 25 underlying order summaries. Contact fields are excluded.',(await core.getSalesOrders({range,page:1,pageSize:25,sort:'newest'})).orders.map(
          ({orderNumber,orderStatus,paymentMethod,paymentStatus,total,refundedAmount,netTotal,createdAt}) => ({orderNumber,orderStatus,paymentMethod,paymentStatus,total,refundedAmount,netTotal,createdAt}))),
      ] : []),
    ];
  }
  if (module === 'profit') {
    const data = await core.getProfit(range);
    const previousData = detailed ? await core.getProfit(makeAnalyticsDateRange({...comparisonDates(range),allowLongRange:true})) : undefined;
    const margin = (value: typeof data.previous) => value.grossProfit !== null && value.recognizedProductRevenue > 0 ? 100*value.grossProfit/value.recognizedProductRevenue : null;
    return [
      headline(selection,module,data.current.actualNetProfitUnavailableReason,comparisons({...data.current,grossMarginPercent:margin(data.current)},{...data.previous,grossMarginPercent:margin(data.previous)})),
      ...(detailed ? [
        reportTable('Monthly profit and expenses','Historical cost and recorded expenses.',data.monthly,['month','grossProfit','expenses'],{label:'month',value:'expenses',format:'money'}),
        reportTable('Expenses by category','Recorded ledger amounts. Missing values indicate that a category had no corresponding record.',
          data.expenseCategories.map((row) => ({...row,comparisonAmount:previousData?.expenseCategories.find((prior) => prior.id===row.id)?.amount ?? null})),
          ['id','name','amount','comparisonAmount'],{label:'name',value:'amount',format:'money'}),
      ] : []),
    ];
  }
  if (module === 'customers') {
    const data = await core.getCustomers(range,1,detailed ? 25 : 1,'spent');
    const frequent = detailed ? await core.getCustomers(range,1,25,'orders') : undefined;
    const sales = await core.getPeriodSalesTotals(range);
    const current = {...data.summary,averageCustomerSpending:data.summary.activeCustomers ? sales.current.netRevenue/data.summary.activeCustomers : null};
    const previous = {...data.previous,averageCustomerSpending:data.previous.activeCustomers ? sales.previous.netRevenue/data.previous.activeCustomers : null};
    return [
      headline(selection,module,'Average customer spending divides recognized net revenue by active customers in the period.',comparisons(current,previous)),
      ...(detailed ? [
        reportTable('Customer acquisition','New customers by day.',data.acquisition,['date','customers'],{label:'date',value:'customers'}),
        reportTable('Customer value rankings','Up to 25 customers sorted by lifetime value.',data.customers.map(({orders,lifetimeValue,segment},index) => ({
          rank:index+1,orders,lifetimeValue,segment,
        })),['rank','orders','lifetimeValue','segment']),
        reportTable('Frequent customers','Up to 25 customers sorted by recognized order count. Identity fields are excluded.',(frequent?.customers ?? []).map(({orders,lifetimeValue,segment},index) => ({
          rank:index+1,orders,lifetimeValue,segment,
        })),['rank','orders','lifetimeValue','segment']),
      ] : []),
    ];
  }
  if (module === 'products') {
    const product = selection.filters?.productId;
    const category = selection.filters?.categoryId;
    const engagement = await core.getProductEngagement(range,product,category);
    const result = [headline(selection,module,'Units from recognized orders within the selected product or category scope.',
      comparisons({unitsSold:engagement.currentUnits},{unitsSold:engagement.previousUnits}))];
    if (!detailed) return result;
    const rankings = [['revenue','Highest revenue products'],['units','Best-selling products'],['slow','Slowest selling products'],
      ['profit','Highest profit products'],['cartAdds','Most added-to-cart products'],['demand','Demand with low conversion']] as const;
    for (const [sort,title] of rankings) {
      const data = await core.getProducts(range,1,25,sort,category,product);
      result.push(reportTable(title,'Up to 25 products. Stock and prices are current snapshots.',
      data.products.filter((row) => sort!=='demand' || row.addingCarts>0).map((row) => ({
        name: row.productName, sku: row.sku, currentPriceBDT: row.price, stock: row.stock, unitsSold: row.unitsSold,
        previousUnitsSold: row.previous.unitsSold, recognizedRevenueBDT: row.recognizedRevenue, previousRevenueBDT: row.previous.recognizedRevenue,
        grossProfitBDT: row.grossProfit, cartAdds: row.cartAdds, previousCartAdds:row.previous.cartAdds,conversionPercent: row.conversionRate,
      })),undefined,{label:'name',value:'recognizedRevenueBDT',format:'money'}));
    }
    result.push(reportTable('Most viewed products','Recorded product view events.',engagement.views,['id','name','sku','views'],{label:'name',value:'views'}),
      reportTable('Product return rates','Units received or returned on recognized sales from the selected order cohort.',engagement.returns,['id','name','sku','soldUnits','returnedUnits','returnRate']));
    return result;
  }
  if (module === 'cart') {
    const repo = new StoreRepository(db);
    const get = (bounds: AnalyticsDateRange) => repo.getCartAnalytics({
      view:'overview',sort:'uniqueCustomers',page:1,pageSize:25,from:bounds.start,to:new Date(bounds.endExclusive.getTime()-1),
    });
    // The analytics service refreshes abandonment states. Run the calls in order to avoid races between writes.
    const now = await get(range);
    const before = await get(makeAnalyticsDateRange({...comparisonDates(range),allowLongRange:true}));
    return [
      headline(selection,module,'Matches the cart dashboard and its abandonment settings.',comparisons(now.summary,before.summary)),
      ...(detailed ? [
        reportTable('Daily cart activity','Recorded item additions and conversions.',now.additionsOverTime,['date','additions','conversions'],{label:'date',value:'additions'}),
        reportTable('Carts by status','Cart cohorts and current status.',now.cartStatusBreakdown,['status','count']),
        reportTable('Cart value distribution','Cart value bands from the cart dashboard.',now.cartValueDistribution,['label','count']),
      ] : []),
    ];
  }
  if (module === 'website') {
    const ga = new GA4Reporting(db);
    const views = detailed ? Object.keys(gaDimensions) as (keyof typeof gaDimensions)[] : ['sources'] as const;
    const result: Dataset[] = [];
    try {
      for (const view of views) {
        const { report } = await ga.report(range,view,1,25);
        if (!report) return [reportTable('Website traffic status','Google Analytics setup is required.',[{ status: 'Unavailable' }])];
        if (result.length === 0) result.push(headline(selection,module,report.definition,report.metrics.map((metric) => ({
          metric:metric.label,selectedPeriod:metric.current,previousPeriod:metric.previous,changePercent:metric.change,unit:'',
        }))));
        if (detailed) result.push(reportTable(titles[view],'Up to 25 GA4 rows ranked by sessions.',report.rows,['label','value','users','purchases'],{label:'label',value:'value'}));
      }
    } catch (error) {
      if (!(error instanceof AnalyticsServiceError)) throw error;
      result.push(reportTable('Website traffic status','GA4 did not return every selected breakdown.',[{ status: error.message }]));
    }
    return result;
  }
  const service = new AdvancedAnalyticsService(db);
  const views = detailed ? advancedViews[module] : advancedViews[module].slice(0,1);
  const sections: Dataset[] = [];
  for (const [view,title] of views) {
    const filter = module==='funnel'||module==='inventory' ? {productId:selection.filters?.productId,categoryId:selection.filters?.categoryId} : {};
    const data = await service.get(module,range,{ page:1,pageSize:25,view,...filter,...(view === 'trend' ? {sort:'name' as const} : {}) });
    if (!sections.length) sections.push(headline(selection,module,data.definition,data.metrics.map((metric) => ({
      metric:metric.label,selectedPeriod:metric.current,previousPeriod:metric.previous,changePercent:metric.change,
      unit:metric.format === 'money' ? 'BDT' : metric.format === 'percent' ? '%' : metric.format === 'days' ? 'days' : '',
    }))));
    if (detailed) sections.push(reportTable(title,`${data.definition} Showing ${data.rows.length} of ${data.total} rows.`,data.rows,undefined,{label:'label',value:'value'}));
  }
  return sections;
}
