# Ask AI — architecture and configuration

## Request flow (`POST /api/ai`)

1. `checkAuth` verifies the user. The document is read through the user's own
   (RLS-bound) Supabase client; no access → `404`, nothing else runs.
2. Conversation history is read **on the server** for `user_id = auth.uid()` and
   the requested `document_id` only. The client never sends past turns.
3. Retrieval is unchanged (BGE-M3 + `match_rag_chunks`, same threshold). For short
   follow-ups only the *query text* is expanded with the previous question.
4. The model gets: system prompt (rules + document metadata), recent turns
   (budgeted), and a final user turn containing the current `<excerpts>` and the
   question.
5. Answer generation goes through the provider chain (`lib/ai/llm`).
6. Only a **complete** answer is saved. Stopped, failed or interrupted streams
   save nothing.

Body: `{ documentId, question, stream?: true }` or `{ documentId, regenerate: true }`.
With `stream: true` the response is newline-delimited JSON:
`status → meta → delta* → done | error`. Without it the response is the previous
JSON shape (`answer`, `retrieval`) plus `persisted`, `sources`, `unsupportedPages`.

## Environment variables

Nothing here is required beyond what already exists for Gemini. **Never commit
values; set them in Vercel (Preview first).**

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | Gemini key (existing). |
| `GEMINI_MODEL` | `gemini-3.6-flash` | Gemini model id. |
| `LLM_PROVIDER` | `gemini` | Primary provider: `gemini`, `groq`, `openrouter`. |
| `LLM_FALLBACK_PROVIDERS` | *(none)* | Comma-separated, tried in order on rate limit / timeout / network / 5xx / empty or malformed output. |
| `LLM_TIMEOUT_MS` | `30000` | Per-provider limit (generate) or max silence between tokens (stream). 1000–120000. |
| `GROQ_API_KEY` | — | Needed only if `groq` is used. |
| `GROQ_MODEL` | — (required if used) | Explicit on purpose: free-tier model lists change. |
| `LLM_ENABLE_OPENROUTER` | *(unset = disabled)* | Must be `true` to allow OpenRouter at all. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | — | Needed only if enabled. Requests ask OpenRouter to avoid endpoints that collect data. |
| `AI_CONTEXT_MAX_MESSAGES` | `8` | Past messages sent to the model (an exchange = 2). |
| `AI_CONTEXT_MAX_CHARS` | `6000` | Character budget for past messages. |

Embeddings (`CLOUDFLARE_*`, `RAG_*`) are untouched. Cloudflare Workers AI is not
used for answers: its free allowance (Neurons/day) is shared with embeddings.

## Behaviour notes

- A provider switch mid-answer never happens: fallback is possible only before
  the first token. After that, a failure is shown to the user as an interrupted
  answer.
- Page references: the server compares pages cited in the answer with the pages
  of the retrieved passages and returns `unsupportedPages`; the UI flags them.
- Helpful / Not helpful is **session-only**. Nothing is stored.
- Raw HTML in model output is shown as text, links are limited to
  http(s)/mailto, images are never loaded.
