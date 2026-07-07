// Minimal OpenAI-compatible chat client shared by all plugins as ctx.ai.
// Config (base URL, key, default model) lives in the secret store under ai:*.
export function createAI(secrets) {
  return {
    configured() {
      return !!(secrets.get('ai:baseUrl') && secrets.get('ai:apiKey'));
    },
    async complete({ prompt, messages, model, maxTokens = 1024, temperature = 0.3 } = {}) {
      const baseUrl = secrets.get('ai:baseUrl');
      const apiKey = secrets.get('ai:apiKey');
      const mdl = model || secrets.get('ai:model') || 'deepseek-chat';
      if (!baseUrl || !apiKey) throw new Error('AI not configured — set ai:baseUrl and ai:apiKey in the secret store.');

      const msgs = messages || [{ role: 'user', content: prompt }];
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: mdl, messages: msgs, max_tokens: maxTokens, temperature }),
      });
      if (!res.ok) throw new Error(`AI ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const json = await res.json();
      return json.choices?.[0]?.message?.content ?? '';
    },
  };
}
