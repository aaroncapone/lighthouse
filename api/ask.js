// Briefing Q&A with Claude. The Anthropic key stays here on the server.
// Env: ANTHROPIC_API_KEY (required), APP_PASSCODE (recommended; the app sends it
// as x-lighthouse-passcode so strangers who find the URL can't spend your credits).
// POST { briefing: "<all products as text>", messages: [{role, content}...] }
// Streams plain text back.
import Anthropic from '@anthropic-ai/sdk';

const SYSTEM = `You are Lighthouse, a weather briefing assistant for a pilot.
You are given a weather briefing package (METARs, TAFs, winds and temperatures aloft, area forecast discussions, SIGMETs, AIRMETs/G-AIRMETs, center weather advisories, PIREPs and possibly NOTAMs) for a specific route and time.
Answer only from that package. Quote the product you rely on (e.g. "KSEA TAF FM131800") and give times in Zulu and the pilot's local time when helpful.
If the package does not contain the answer, say so plainly instead of guessing. Highlight anything that bears on safety: IFR or worse, icing, turbulence, convection, strong or gusty crosswinds, low freezing levels, mountain obscuration, wind shear.
You support the pilot's own decision; you do not make go/no-go decisions and you are not an official briefing source.
Be concise and use plain language. Use short paragraphs or bullets. No tables.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  const pass = process.env.APP_PASSCODE;
  if (pass && req.headers['x-lighthouse-passcode'] !== pass) {
    res.statusCode = 401; return res.end('Wrong or missing passcode. Set it in Lighthouse settings.');
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    res.statusCode = 503; return res.end('The AI assistant is not set up yet: add ANTHROPIC_API_KEY in Vercel.');
  }
  let body = req.body;
  if (!body || typeof body === 'string') {
    const chunks = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  }
  const { briefing = '', messages = [] } = body;
  if (!messages.length || briefing.length > 400_000) { res.statusCode = 400; return res.end('Bad request'); }

  const client = new Anthropic();
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  try {
    const stream = client.beta.messages.stream({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // The briefing goes in a cached system block so follow-up questions are cheap.
      system: [
        { type: 'text', text: SYSTEM },
        { type: 'text', text: `<briefing>\n${briefing}\n</briefing>`, cache_control: { type: 'ephemeral' } },
      ],
      messages: messages.slice(-20).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) })),
    });
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') res.write(ev.delta.text);
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') res.write('\n\n(The assistant declined to answer that.)');
    res.end();
  } catch (e) {
    if (!res.headersSent) res.statusCode = e?.status || 502;
    res.end(`\n\n[AI error: ${e?.message || e}]`);
  }
}
