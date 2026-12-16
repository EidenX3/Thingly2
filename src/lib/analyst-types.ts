import type { ReportModule } from './business-export-options.ts';
export type Cell = string | number | boolean | null;
export type AnalystEvidence = {
  title: string;
  source: string;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  definition: string;
  rows: Record<string,Cell>[];
  chart?: {label:string;value:string;format?:'money'};
  route: string;
};
export type ReportDraft = {from:string;to:string;comparison?:{from:string;to:string};modules:ReportModule[]};
export type AnalystTurn = {question:string;answer:string;evidence:AnalystEvidence[];draft?:ReportDraft;at:string};
