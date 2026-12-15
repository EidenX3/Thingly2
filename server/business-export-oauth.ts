import { createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import type { PrismaClient } from '@prisma/client';
import { AnalyticsServiceError } from './business-analytics.ts';

const scope = 'https://www.googleapis.com/auth/spreadsheets';
const dashboard = '/admin/business-intelligence/exports';
const tokenKey = (owner:string) => 'export-sheets-token:' + owner;
const pendingKey = (owner:string) => 'export-sheets-pending:' + owner;
const digest = (value:string) => createHash('sha256').update(value).digest('hex');

function config() {
  const clientId=process.env.BUSINESS_EXPORT_OAUTH_CLIENT_ID?.trim();
  const secret=process.env.BUSINESS_EXPORT_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri=process.env.BUSINESS_EXPORT_OAUTH_REDIRECT_URI?.trim();
  const key=Buffer.from(process.env.BUSINESS_EXPORT_OAUTH_ENCRYPTION_KEY ?? '','base64');
  if (!clientId || !secret || !redirectUri || key.length!==32) return undefined;
  const url=new URL(redirectUri);
  if (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) return undefined;
  return { clientId,secret,redirectUri,key };
}

export function sheetsOAuthConfigured() {
  try { return Boolean(config()); } catch { return false; }
}

function required() {
  if (!sheetsOAuthConfigured()) throw new AnalyticsServiceError('Configure the Google OAuth client and encryption key first.',409);
  return config()!;
}

function seal(token:string,key:Buffer) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),encrypted].map((part) => part.toString('base64url')).join('.');
}

function open(token:string,key:Buffer) {
  const [iv,tag,payload]=token.split('.').map((part) => Buffer.from(part,'base64url'));
  if (iv?.length!==12 || tag?.length!==16 || !payload?.length) throw new Error('Invalid encrypted token');
  const cipher=createDecipheriv('aes-256-gcm',key,iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(payload),cipher.final()]).toString('utf8');
}

export async function sheetsOAuthConnected(db:PrismaClient,owner:string) {
  return sheetsOAuthConfigured() && Boolean(await db.storeSetting.findUnique({where:{key:tokenKey(owner)},select:{id:true}}));
}

export async function beginSheetsOAuth(db:PrismaClient,owner:string) {
  const options=required();
  const state=randomBytes(32).toString('base64url');
  const verifier=randomBytes(48).toString('base64url');
  const value={stateHash:digest(state),verifier,expires:Date.now()+10*60*1000};
  await db.storeSetting.upsert({where:{key:pendingKey(owner)},create:{key:pendingKey(owner),value},update:{value}});
  const client=new OAuth2Client(options.clientId,options.secret,options.redirectUri);
  const url=client.generateAuthUrl({scope,access_type:'offline',prompt:'consent',state,
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256' as never});
  return {url,cookie:owner+'.'+state,secure:options.redirectUri.startsWith('https:')};
}

export async function finishSheetsOAuth(db:PrismaClient,cookie:string,returnedState:string,code:string) {
  const options=required();
  const [owner,state,extra]=cookie.split('.');
  if (extra || !/^[a-z0-9]{10,50}$/i.test(owner ?? '') || !/^[\w-]{43}$/.test(state ?? '') || !/^[\w-]{43}$/.test(returnedState) ||
    returnedState.length!==state.length || !timingSafeEqual(Buffer.from(state),Buffer.from(returnedState))) {
    throw new AnalyticsServiceError('Google Sheets connection expired. Start again from the export centre.',400);
  }
  const pending=await db.storeSetting.findUnique({where:{key:pendingKey(owner)}});
  const value=pending?.value as {stateHash?:string; verifier?:string; expires?:number} | undefined;
  if (!pending || !value?.expires || value.expires<Date.now() || value.stateHash!==digest(state) || !value.verifier) {
    throw new AnalyticsServiceError('Google Sheets connection expired. Start again from the export centre.',400);
  }
  const used=await db.storeSetting.deleteMany({where:{id:pending.id,value:{equals:pending.value}}});
  if (!used.count) throw new AnalyticsServiceError('This Google Sheets connection request was already used.',400);
  const user=await db.user.findUnique({where:{id:owner},select:{role:true,accountStatus:true,adminPermissions:{select:{permission:true}}}});
  if (user?.role!=='ADMIN' || user.accountStatus!=='ACTIVE' || !['view_analytics','manage_settings'].every((permission) => user.adminPermissions.some((grant) => grant.permission===permission))) {
    throw new AnalyticsServiceError('Google Sheets connection requires export and settings permissions.',403);
  }
  const client=new OAuth2Client(options.clientId,options.secret,options.redirectUri);
  const response=await client.getToken({code,codeVerifier:value.verifier}).catch(() => null);
  if (!response?.tokens.refresh_token || !response.tokens.scope?.split(' ').includes(scope)) {
    throw new AnalyticsServiceError('Google did not grant offline Sheets access. Connect again and grant Sheets access.',409);
  }
  const encrypted={token:seal(response.tokens.refresh_token,options.key)};
  await db.storeSetting.upsert({where:{key:tokenKey(owner)},create:{key:tokenKey(owner),value:encrypted},update:{value:encrypted}});
  return dashboard + '?sheets=connected';
}

export async function revokeSheetsOAuth(db:PrismaClient,owner:string) {
  const row=await db.storeSetting.findUnique({where:{key:tokenKey(owner)}});
  await db.storeSetting.deleteMany({where:{key:{in:[tokenKey(owner),pendingKey(owner)]}}});
  const options=config();
  const {token}=(row?.value ?? {}) as {token?:string};
  if (options && token) {
    try { await new OAuth2Client().revokeToken(open(token,options.key)); } catch { /* Local credentials remain deleted. */ }
  }
}

export async function sheetsOAuthClient(db:PrismaClient,owner:string) {
  const options=required();
  const row=await db.storeSetting.findUnique({where:{key:tokenKey(owner)}});
  const {token}=(row?.value ?? {}) as {token?:string};
  if (!token) throw new AnalyticsServiceError('Connect a Google account before choosing this workbook destination.',409);
  const client=new OAuth2Client(options.clientId,options.secret,options.redirectUri);
  try { client.setCredentials({refresh_token:open(token,options.key)}); }
  catch { throw new AnalyticsServiceError('Reconnect Google Sheets after the server encryption key changed.',409); }
  return client;
}
