import type { AssistantEvent, AssistantPreferences, ChatMessage } from '@/lib/assistant/types';
import { SYSTEM_STABLE, buildPreferencesNote } from './prompt';
import { ASSISTANT_TOOLS, runTool, type ToolContext } from './tools';
import { minimizeProviderInput, streamGatewayStep, redactContact, type RuGateway, type GatewayMessage, type GatewayTool } from './ruGateway';
import { MSG_UNAVAILABLE } from './run';

const MAX_STEPS=5;
export async function runRuAssistant({config,messages,prefs,emit,signal,fetchImpl}: {
 config:RuGateway;messages:ChatMessage[];prefs:AssistantPreferences;emit:(event:AssistantEvent)=>void;signal:AbortSignal;fetchImpl?:typeof fetch;
}) {
 const safe=minimizeProviderInput(messages,prefs);
 const note=buildPreferencesNote(safe.prefs);
 const conversation:GatewayMessage[]=[{role:'system',content:SYSTEM_STABLE+(note?'\n\n'+note:'')},...safe.messages];
 const tools:GatewayTool[]=ASSISTANT_TOOLS.flatMap(t=>'input_schema' in t ? [{type:'function' as const,function:{name:t.name,description:t.description,parameters:t.input_schema}}]:[]);
 const ctx:ToolContext={prefs:{...safe.prefs},emit};
 let wroteText=false;
 try {
  for(let step=0;step<MAX_STEPS;step++) {
   let stepHasText=false;
   const result=await streamGatewayStep({config,messages:conversation,tools,signal,fetchImpl,onText(delta){if(!stepHasText&&wroteText)emit({t:'text',v:'\n\n'});wroteText=true;stepHasText=true;emit({t:'text',v:delta});}});
   if(result.finish==='content_filter'){emit({t:'error',v:'С этим вопросом я помочь не могу. Давайте вернёмся к ремонту.'});return;}
   if(result.finish==='length'){emit({t:'error',v:MSG_UNAVAILABLE});return;}
   if(result.finish==='stop'){emit({t:'done'});return;}
   conversation.push({role:'assistant',content:result.text||null,tool_calls:result.calls});
   for(const call of result.calls){
    const args=JSON.parse(call.function.arguments,(key,value)=>typeof value==='string'?redactContact(value):value);
    const outcome=runTool(call.function.name,args,ctx);
    conversation.push({role:'tool',tool_call_id:call.id,content:outcome.content});
   }
  }
  emit({t:'error',v:MSG_UNAVAILABLE});
 } catch {
  if(signal.aborted)return;
  console.error('[assistant] local gateway failed');
  emit({t:'error',v:MSG_UNAVAILABLE});
 }
}
