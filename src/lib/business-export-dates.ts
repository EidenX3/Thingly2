import { reportRange, type ReportRange } from './business-report-dates.ts';

export const exportPresets = {
  today:'Today',yesterday:'Yesterday','7d':'Last 7 days','30d':'Last 30 days','90d':'Last 90 days',
  week:'This week',previousWeek:'Previous week',month:'This month',previousMonth:'Previous month',
  year:'This year',previousYear:'Previous year',all:'All time',custom:'Custom dates',
} as const;
export type ExportPreset = keyof typeof exportPresets;
function shift(date: string,days: number) { return new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10); }

export function exportPresetDates(preset: Exclude<ExportPreset,'custom'>, now = new Date()):ReportRange {
  const today=reportRange('today',now).to;
  if (preset==='all') return {from:today,to:today};
  if (preset==='previousYear') {
    const year=Number(today.slice(0,4))-1;
    return {from:year+'-01-01',to:year+'-12-31'};
  }
  if (preset==='week' || preset==='previousWeek') {
    const weekday=new Date(today).getUTCDay();
    const monday=shift(today,-((weekday+6)%7));
    return preset==='week' ? {from:monday,to:today} : {from:shift(monday,-7),to:shift(monday,-1)};
  }
  return reportRange(preset,now);
}

export function calendarComparison(range:ReportRange, basis:'month'|'year'):ReportRange {
  const start=new Date(range.from+'T00:00:00Z');
  const year=start.getUTCFullYear()-(basis==='year' ? 1 : 0);
  const month=basis==='year' ? 0 : start.getUTCMonth()-1;
  return {
    from:new Date(Date.UTC(year,month,1)).toISOString().slice(0,10),
    to:new Date(Date.UTC(year,month+(basis==='year' ? 12 : 1),0)).toISOString().slice(0,10),
  };
}
