# Thingly AI Business Analyst

Open **Admin → Business Intelligence → AI Business Analyst**. Use **CMS & Settings → AI Configuration** to manage the provider. The analyst uses the Phase 1–4 calculation services, existing Firebase-backed administrator permissions, and Recharts. Report drafts prefill the existing Export Centre. An administrator still selects a format and queues the export.

## Provider setup

1. In Groq, check the model and limits for your organization. The candidate default is `openai/gpt-oss-20b`, which Groq documents as supporting local tool calls. Its public rate-limit table is not proof of eligibility, pricing, or quota for a particular account. [Model card](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Rate-limit documentation](https://console.groq.com/docs/rate-limits)
2. Set `GROQ_API_KEY` as a server-only Hostinger environment variable. Set `GROQ_MODEL` to the model you verified if different from the candidate. Leave `GROQ_ENABLED=false` during setup. A saved admin configuration takes precedence over the environment defaults.
3. Use **Test saved model** in AI Configuration. This submits one harmless local function call through Groq's official Chat Completions API. Check your own Groq plan before enabling the analyst. The application never changes providers or models automatically.
4. Set daily and monthly request limits and an output token limit. Add both token prices if you want an estimated monthly spending cap. Each provider request counts, including tool follow-ups and connection tests. Estimated spending covers this application only. Unknown usage reserves its estimated cost against a configured cap until the month ends.

## Data and access

The approved tools are `get_analytics`, `get_business_overview`, and `prepare_report`. The analytics tool covers sales, profitability and expense categories, customer cohorts and anonymized rankings, products, carts, GA4, funnel, marketing, inventory, delivery, returns, search, wishlist, and locations. The tool checks administrator access and validates each invocation. It cannot run SQL from model input, mutate commerce data, or execute exports.

The analyst shows Dhaka dates, comparison dates, definitions, and bounded source tables. Chart specifications and numeric evidence come from the backend. Cart figures in chat use the read-only funnel cohort service. Missing or estimated measures retain the source definition. The assistant must not infer causation from the dashboard alone. Common identifier and credential patterns are redacted, but free text may contain details that automated redaction cannot recognize. Avoid entering private customer information in chat.

Conversation records are owner-scoped. The system keeps the most recent sixteen turns, sends at most four recent turns to Groq plus a compact digest of older report references, and removes expired records when the conversation list loads. The read-only insight refresh uses deterministic comparisons without making a Groq request.

The app enforces provider call limits, an overall timeout, a capped context, and six tool invocations per chat request. A provider 429 sets a cooldown using Retry-After and prevents network retries during that period. Tool and request audit logs record the action without prompt text or customer data.

## Routes and persistence

- `GET /api/admin/analyst/status`, `GET/PUT /config`, and `POST /test` under the same prefix.
- `GET/POST /conversations`, `GET/PATCH/DELETE /conversations/:id`, and `POST /conversations/:id/clear` or `/ask`.
- `POST /api/admin/analyst/insights` for a deterministic period comparison.

Migration `20261216190000_analyst` adds `analyst_conversations` and `analyst_usage`. The existing settings and audit tables hold AI configuration and audit events. The provider key stays in server configuration only.

## Future release

After approval, back up the production database and release the reviewed commit using Hostinger's existing `build:hostinger-migrate` workflow. Verify that Prisma applied the analyst migration and that the authenticated setup panel loads. Run the connection test only after an administrator configures credentials and requests it. Responses currently arrive as a verified result after tool use, with a cancellable loading state. Token streaming, additional providers, and live account verification are pending.
