# Marketing Intelligence — M3/M4/M5: Influencer Scout

The Scout is available to **administrators only** (including its API). Regular marketing users can still manage imported influencers through the M1/M2 database. This intentionally keeps spending, configuration and automated execution under admin control.

## Enable on the VPS

After deploying the new code, add these environment variables to the existing server-side .env used by Docker Compose:

```dotenv
MARKETING_SCOUT_ENABLED=true
MARKETING_OPENAI_API_KEY=
MARKETING_YOUTUBE_API_KEY=
```

Set at least one key. Never commit keys, enter them into Angular, or expose them to the browser. The two compose files pass these variables to the API container only. Recreate the API container using the same production compose workflow as normal. No external API requests occur with the flag off (default). The daily schedule also defaults to off.

- OpenAI: create a dedicated project/key at https://platform.openai.com/; enable billing and set project usage alerts/limits where available. Start with a low project budget.
- YouTube: enable YouTube Data API v3 in Google Cloud, create an API-restricted key, and restrict it to the server's IP where possible.
- ChatGPT Plus is separate from OpenAI API billing.

## First manual run

1. Open Marketing → Influencer Scout as an admin.
2. Select the configured provider and category. Default target: Egypt, football skills, 2,000–30,000 followers, 10 candidates.
3. Save settings; click Run scout now and confirm. The API returns a run ID immediately and the UI checks running jobs.
4. Review the actual profile and source. No AI result is represented as verified. Confirm name and country to import as Discovered, or dismiss.
5. Imported OpenAI follower counts are unverified observations. YouTube counts are transient candidate observations and aren't copied into the creator database; enter manually verified values if needed. YouTube candidate snapshots are removed after 29 days, so refresh/review public profiles before relying on old information. Unknown data remains null.
6. Enable the daily schedule only after manually reviewing several successful runs.

## Providers and usage
- OpenAI Responses API, fixed gpt-5.4-mini, web_search, low search context, maximum two tool calls and 3,000 output tokens; strict JSON schema. The application rejects results unless the profile occurs in returned web sources and the evidence URL is cited. Search coverage may be sparse, especially Instagram/TikTok. No scraping, private account access, audience-demographic claims or automated messages.
- YouTube Data API: one search.list and at most one channels.list per run; subscriber counts may be rounded/hidden, location unknown when not declared. Region relevance does not establish a creator's country.
- Candidate suggestions are persisted with sources and review status. Existing profile handles and duplicate candidates are skipped; results never overwrite manual creator records.
- Daily scheduling uses Africa/Cairo timezone and runs once per local calendar day at or after the configured hour. It catches up after restart if that day hasn't been reserved. A DB settings-row lock plus a partial unique index prevent concurrent runs. Interrupted executions are marked failed after ten minutes, with no automatic retry.
- UTC calendar month limits count all attempted runs, including failures. Default 10 runs and $5 reserved budget. Each OpenAI run reserves 50 US cents before any provider call. YouTube reserves 0 cents but counts toward the run limit. App usage uses the greater of the reservation and observed estimated token/tool cost. Failed responses keep their reservation.
- Costs are estimates, not a hard guarantee of OpenAI's final invoice. The provider may charge more than a reservation, prices may change, and aborted responses can still be billed. Use a dedicated API project and provider-side controls for actual billing. The default 50-cent reservation is intentionally conservative and is not the price of a run.
- Estimated cost formula uses gpt-5.4-mini input $0.75/1M, output $4.50/1M and $0.01 per web search call. No automatic retries. Provider HTTP error bodies are never persisted.

Official references:
- https://developers.openai.com/api/docs/guides/tools-web-search
- https://developers.openai.com/api/docs/guides/structured-outputs
- https://developers.openai.com/api/docs/models/gpt-5.4-mini
- https://developers.openai.com/api/docs/pricing
- https://developers.google.com/youtube/data/reference/rest/v3/search/list
- https://developers.google.com/youtube/data/reference/rest/v3/channels/list

## Backend API

All scout endpoints are admin-only:
- GET /marketing/scout — configuration, readiness flags (no secrets), budget, latest 20 runs and latest 100 pending candidates.
- PUT /marketing/scout/settings — replace validated settings.
- POST /marketing/scout/runs — reserve and start one asynchronous manual run.
- POST /marketing/scout/candidates/:id/import — manually confirm name and country, create an unverified profile atomically.
- POST /marketing/scout/candidates/:id/dismiss — dismiss pending suggestion.

The reversible migration creates settings, run and candidate tables. M1/M2 tables remain intact. Disable the environment flag or turn off the daily schedule to stop new automated requests. Already-started provider calls may finish.

M6 adds an evidence-backed, unverified AI content-fit suggestion to the existing OpenAI response. See [Qualification & Outreach](marketing-qualification-outreach.md). No additional provider calls are made.
