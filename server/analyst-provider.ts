import { z } from 'zod';

export class AnalystFault extends Error {
  constructor(message:string,readonly status:number,readonly retryAt?:Date) { super(message); }
}

export const providerCall = z.object({
  id:z.string().min(1).max(100),
  type:z.literal('function'),
  function:z.object({name:z.string().max(60),arguments:z.string().max(5000)}),
});
const result = z.object({
  choices:z.array(z.object({message:z.object({content:z.string().nullish(),tool_calls:z.array(providerCall).max(6).optional()})})).min(1),
  usage:z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative()}).optional(),
});

export type Completion = z.infer<typeof result>;
export type ProviderMessage = {role:string;content:string|null;tool_call_id?:string;tool_calls?:z.infer<typeof providerCall>[]};
export interface AnalystProvider {
  complete(messages:ProviderMessage[],tools:object[],outputLimit:number,signal:AbortSignal):Promise<Completion>;
}

export class GroqProvider implements AnalystProvider {
  constructor(private readonly key:string,private readonly model:string) {}

  async complete(messages:ProviderMessage[],tools:object[],outputLimit:number,signal:AbortSignal) {
    const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
      method:'POST',signal,headers:{Authorization:'Bearer '+this.key,'Content-Type':'application/json'},
      body:JSON.stringify({model:this.model,messages,max_completion_tokens:outputLimit,
        ...(this.model.startsWith('openai/gpt-oss-')?{reasoning_effort:'low'}:{}),
        ...(tools.length ? {tools,tool_choice:'auto',parallel_tool_calls:false} : {})}),
    }).catch(() => {
      throw new AnalystFault(signal.aborted ? 'The request stopped or timed out.' : 'Groq could not be reached.',signal.aborted?408:502);
    });
    if (response.status===429) {
      const value=response.headers.get('retry-after');
      const seconds=value && Number.isFinite(Number(value)) ? Number(value) : value ? (Date.parse(value)-Date.now())/1000 : 60;
      const retryAt=new Date(Date.now()+1000*(Number.isFinite(seconds)?Math.max(1,seconds):60));
      throw new AnalystFault('Groq rate limit reached. Try again after the cooldown.',429,retryAt);
    }
    if ([401,403].includes(response.status)) throw new AnalystFault('Groq rejected the API credentials or model access.',502);
    if ([400,404].includes(response.status)) throw new AnalystFault('Groq rejected the model or tool configuration. Check the selected model and account access.',502);
    if (!response.ok) throw new AnalystFault('Groq is temporarily unavailable.',502);
    const parsed=result.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new AnalystFault('Groq returned an invalid completion.',502);
    return parsed.data;
  }
}
