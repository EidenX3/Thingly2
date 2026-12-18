export const catalogTools=[
  {name:'search_products',description:'Search public Thingly products by name, category or SKU. Returns up to 12 products with BDT prices, availability and product links.',
    inputSchema:{type:'object',properties:{query:{type:'string',maxLength:80,description:'Name, category or SKU. Omit to browse newest items.'}},additionalProperties:false}},
  {name:'get_product',description:'Get the current public details and available variants of a Thingly product by its slug.',
    inputSchema:{type:'object',properties:{slug:{type:'string',minLength:1,maxLength:191}},required:['slug'],additionalProperties:false}},
].map(t=>({...t,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}));

type Context={registerTool:(tool:unknown)=>unknown};
export function registerCatalogTools(){
  const context=(document as Document & {modelContext?:Context}).modelContext ??
    (navigator as Navigator & {modelContext?:Context}).modelContext;
  if(!context?.registerTool) return;
  for(const tool of catalogTools){
    try{
      context.registerTool({...tool,async execute(args:unknown={}){
        try {
          const response=await fetch('/mcp',{method:'POST',credentials:'omit',
            headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
            body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tool.name,arguments:args}})});
          const data=await response.json();
          if(response.ok && data.result) return data.result;
        }catch { /* use a generic response without internal diagnostics */ }
        return {isError:true,content:[{type:'text',text:'Check the product search or slug and try again.'}]};
      }});
    }catch { /* Experimental browser APIs must never block shopping. */ }
  }
}
