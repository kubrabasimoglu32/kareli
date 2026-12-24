// OpenRouter bağlantısı: Gemini ile aynı istem, aynı şema, aynı doğrulama.
import { DECISION_SCHEMA } from './schema.js';
import { SYSTEM, IntentError, httpError, parseDecision, userMessage, askGemini } from './gemini.js';

// İlk model asıldır; meşgul ya da kapalıysa OpenRouter sıradakine geçer.
export const OPENROUTER_MODELS = ['z-ai/glm-5.3:free', 'nvidia/nemotron-3.5-super-vl:free', 'prime-intellect/intellect-4:free'];
export const isOpenRouterKey = (key) => /^sk-or-/.test(key);

export function buildChat(input) {
  return {
    models: OPENROUTER_MODELS,
    temperature: 0,
    max_tokens: 4096,
    reasoning: { effort: 'low' },
    messages: [
      { role: 'system', content: `${SYSTEM}\n\nYALNIZCA şu JSON şemasına uyan tek bir JSON nesnesi döndür:\n${JSON.stringify(DECISION_SCHEMA)}` },
      { role: 'user', content: userMessage(input) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'karar', strict: false, schema: DECISION_SCHEMA } },
    provider: { require_parameters: true },
  };
}

export async function askOpenRouter(input, { key, signal, fetchFn = fetch }) {
  let data;
  try {
    const res = await fetchFn('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(buildChat(input)),
    });
    if (!res.ok) throw httpError(res.status, await res.text());
    data = await res.json();
  } catch (e) {
    if (e instanceof IntentError) throw e;
    if (signal?.aborted) throw new IntentError('timeout');
    if (e instanceof SyntaxError) throw new IntentError('bad_output');
    throw new IntentError('network');
  }
  // OpenRouter bazı hataları 200 durum koduyla gövdede bildirir.
  const err = data?.error ?? data?.choices?.[0]?.error;
  if (err) throw httpError(Number(err.code) || 500, String(err.message ?? ''));
  const text = String(data?.choices?.[0]?.message?.content ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  return parseDecision(text, input.widgets);
}

/** Anahtarın türüne göre doğru sağlayıcıyı çağırır. */
export const askAI = (input, opts) => (isOpenRouterKey(opts.key) ? askOpenRouter : askGemini)(input, opts);
