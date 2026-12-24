import type { AssistantPreferences, ChatMessage } from '@/lib/assistant/types';

// Only explicit, separately verified internal Russian models on fixed endpoints.
// No environment Base URL, proxy, fallback, external model list or automatic retry.
const PROVIDERS = {
  'timeweb-local': { url: 'https://api.timeweb.ai/v1/chat/completions', key: 'TIMEWEB_AI_API_KEY' },
  'cloudru-local': { url: 'https://foundation-models.api.cloud.ru/v1/chat/completions', key: 'CLOUDRU_API_KEY' },
} as const;
export type RuProvider = keyof typeof PROVIDERS;
export type RuGateway = { provider: RuProvider; apiKey: string; model: string; url: string };
export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type GatewayMessage = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
export type GatewayTool = { type: 'function'; function: { name: string; description?: string; parameters: object } };
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_TOOL_BYTES = 16384;
const MAX_TOOLS = 8;

export function getRuGateway(env: NodeJS.ProcessEnv = process.env): RuGateway | null {
  const provider = env.ASSISTANT_PROVIDER as RuProvider;
  if (!Object.hasOwn(PROVIDERS, provider) || env.ASSISTANT_RU_PROCESSING_APPROVED !== 'true' || env.ASSISTANT_RU_FALLBACK_DISABLED !== 'true') return null;
  const { url, key } = PROVIDERS[provider];
  const apiKey = env[key];
  const model = env.ASSISTANT_RU_MODEL;
  // Single explicitly verified model ID. Never derive local status from the brand name.
  const approved = env.ASSISTANT_RU_VERIFIED_LOCAL_MODEL;
  if (!apiKey || !model || model !== approved || !/^[a-zA-Z0-9._/-]{1,160}$/.test(model)) return null;
  // Cloud.ru's published internal-model catalog explicitly verifies this ID.
  // Additional models require a fresh provider/locality review.
  if (provider === 'cloudru-local' && model !== 'GigaChat/GigaChat-4-37B-A3') return null;
  return { provider, apiKey, model, url };
}

// Defense in depth, NOT a guarantee of anonymization: mask obvious contact/ID
// patterns and likely street addresses before calling an approved local model.
// The separate lead form/handoff still receives details only on explicit action.
export function redactContact(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[контакт скрыт]')
    .replace(/(?:https?:\/\/|www\.|t\.me\/)[^\s<>()]+/gi, '[ссылка скрыта]')
    .replace(/(?<![A-Za-zА-Яа-яЁё0-9])@[A-Za-zА-Яа-яЁё0-9_]{3,}/g, '[контакт скрыт]')
    .replace(/(?<!\d)\+?\d(?:[\s().-]*\d){9,14}(?!\d)/g, '[номер скрыт]')
    .replace(/(?:\bул\.|улица|проспект|пр-т|переулок|пер\.|набережная|наб\.)\s+[A-Za-zА-Яа-яЁё\s.-]{1,60}[,\s]+(?:д\.|дом\s*)?\s*\d+[A-Za-zА-Яа-яЁё\d/-]*(?:[,\s]+(?:кв\.|квартира)\s*\d+)?/gi, '[адрес скрыт]');
}
export function minimizeProviderInput(messages: ChatMessage[], prefs: AssistantPreferences) {
  // Free-form notes are not needed for deterministic pricing tools. Keep them
  // in the browser/cabinet workflows rather than repeating them to the model.
  const { notes: _notes, ...structured } = prefs;
  return { messages: messages.map(m => ({ role: m.role, content: redactContact(m.content) })), prefs: structured };
}

export async function streamGatewayStep({ config, messages, tools, signal, onText, fetchImpl = fetch }: {
  config: RuGateway; messages: GatewayMessage[]; tools: GatewayTool[]; signal: AbortSignal;
  onText: (delta: string) => void; fetchImpl?: typeof fetch;
}): Promise<{ text: string; calls: ToolCall[]; finish: string }> {
  if (config.url !== PROVIDERS[config.provider].url) throw Error('gateway config invalid');
  const response = await fetchImpl(config.url, {
    method: 'POST', redirect: 'error', cache: 'no-store',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ model: config.model, messages, tools, tool_choice: 'auto', stream: true, max_tokens: 4000,
      ...(config.provider === 'cloudru-local' && config.model === 'GigaChat/GigaChat-4-37B-A3' ? { chat_template_kwargs: { reasoning: false } } : {}) }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  });
  // Dedicated Timeweb key must be configured with NO fallback; the check below
  // detects misconfiguration but cannot undo a transfer. Never retry/fallback.
  const fallback = response.headers.get('x-timeweb-attempted-fallbacks');
  if (fallback !== null && fallback !== '0') throw Error('provider fallback detected');
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw Error('gateway response invalid');
  let text = '', finish = '', buf = '', bytes = 0;
  const calls = new Map<number, ToolCall>();
  const allowed = new Set(tools.map(t => t.function.name));
  const decoder = new TextDecoder();
  let done = false;
  const parseLine = (line: string) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (data === '[DONE]') { done = true; return; }
    if (done) throw Error('gateway data after end');
    const chunk = JSON.parse(data) as { model?: string; error?: unknown; choices?: { index?: number; finish_reason?: string | null; delta?: { content?: string | null; tool_calls?: { index: number; id?: string; type?: string; function?: {name?: string; arguments?: string} }[] } }[] };
    if (chunk.error || (chunk.model && chunk.model !== config.model)) throw Error('gateway model or response invalid');
    for (const choice of chunk.choices || []) {
      if (choice.index !== undefined && choice.index !== 0) throw Error('unexpected gateway choice');
      const delta = choice.delta;
      if (delta?.content) {
        if (typeof delta.content !== 'string' || text.length + delta.content.length > 100_000) throw Error('gateway text limit');
        text += delta.content; onText(delta.content);
      }
      for (const t of delta?.tool_calls || []) {
        if (!Number.isInteger(t.index) || t.index < 0 || t.index >= MAX_TOOLS || (t.type && t.type !== 'function')) throw Error('gateway tool format');
        const call = calls.get(t.index) || { id: '', type: 'function' as const, function: { name: '', arguments: '' } };
        if (t.id) call.id += t.id;
        if (t.function?.name) call.function.name += t.function.name;
        if (t.function?.arguments) call.function.arguments += t.function.arguments;
        if (call.id.length > 200 || call.function.name.length > 100 || call.function.arguments.length > MAX_TOOL_BYTES) throw Error('gateway tool limit');
        calls.set(t.index,call);
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }
  };
  const reader = response.body.getReader();
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw Error('gateway stream limit');
      buf += decoder.decode(part.value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0,i).replace(/\r$/,''); buf=buf.slice(i+1); parseLine(line); }
    }
    buf += decoder.decode(); if(buf.trim()) parseLine(buf.replace(/\r$/,''));
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
  if (!done || !['stop','tool_calls','length','content_filter'].includes(finish)) throw Error('incomplete gateway stream');
  const ordered = Array.from(calls.entries()).sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
  if (finish === 'tool_calls') {
    const ids = new Set<string>();
    if (!ordered.length) throw Error('missing tool calls');
    for (const c of ordered) {
      if (!/^[a-zA-Z0-9._:-]{1,200}$/.test(c.id) || ids.has(c.id) || !allowed.has(c.function.name)) throw Error('unauthorized tool request');
      const args: unknown = JSON.parse(c.function.arguments);
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('invalid tool arguments');
      ids.add(c.id);
    }
  } else if (ordered.length) throw Error('incomplete tool calls');
  return { text, calls: ordered, finish };
}
