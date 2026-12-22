# Marketing Intelligence — M6/M7: Qualification and outreach

Marketing → Qualification & Outreach is available to admins, employees, and accountants explicitly granted Marketing permission. The Scout configuration remains admin-only.

## M6 — Ranking

The existing OpenAI Scout request now asks for an estimated content-fit rating from 0 to 5, or null if public evidence is insufficient. Candidates with a rating are presented in descending relevance order. Imported OpenAI suggestions retain the rating, reason and source URL. YouTube suggestions have no AI rating. This is included in the existing bounded discovery request, not a second paid request.

The Scout suggestion is visibly unverified and is **not** included in the reviewed suitability score. A reviewer can record the evidence they checked and set the following fields:

| Criterion | Weight | Scoring |
|---|---:|---|
| Football content relevance | 30 | Reviewed 0–5 rating × 6 |
| Audience located in Egypt | 25 | Reviewed audience percentage / 4 |
| Engagement rate | 20 | Reviewed rate × 4, capped at 20 (5% benchmark) |
| Content quality | 10 | Reviewed 0–5 rating × 2 |
| Posting consistency | 10 | Reviewed 0–5 rating × 2 |
| Public contact available | 5 | Confirmed yes = 5; no = 0. Listed business email is a fallback signal when not manually assessed. |

The score is rounded to an integer. It is earned points out of 100, not an AI prediction or a probability of success. Unknown fields contribute neither points nor evidence coverage. Known zero is different from unknown. Coverage sums the weights of the criteria with values. A creator's country is not their audience country. Neither follower count nor missing engagement measurements are used to invent an audience statistic.

The ranking is server-side, paginated and sorted by score then coverage. A review with any assessed value requires an evidence URL or notes describing the evidence (e.g. creator-provided audience insights, public content samples and measurement period). The team can clear a metric back to unknown. Assessment changes retain the AI suggestion separately.

## M7 — Outreach

1. Open a creator from the ranking.
2. Select Egyptian Arabic or English, a channel, initial contact or follow-up, and proposed product trial / affiliate discussion / both.
3. Optionally enter a specific piece of content you actually reviewed, in the chosen language.
4. Generate a draft. The local template uses the creator's name and the chosen offer; it does not invent a compliment, guarantee a product shipment or promise unapproved commission rates.
5. Edit and save the draft, then approve it. Approved messages are immutable; discard and generate a replacement if necessary.
6. Copy the approved message and send it externally yourself. After sending, explicitly mark it sent in Kora World. The app records the timestamp and advances Discovered or Approved creators to Contacted only, leaving later statuses untouched.
7. Follow-up drafts require a previously recorded external send. Rejected creators cannot create, approve or mark outreach sent. Drafts and approved unsent messages can be discarded. Sent history cannot be altered using these endpoints.

No outbound messaging SDK, automated DM, contact scraping, AI text-generation calls or paid outreach calls are used. Drafts and records are stored in the database with revisions, actor IDs and timestamps. The UI shows the latest 100 outreach messages per creator. Deleting a creator deletes its qualifications and outreach history, consistently with M2 creator deletion.

## API

All endpoints use Marketing permission:

- GET /marketing/qualification — ranked page, optional search/status/offset/limit.
- GET /marketing/qualification/:id — creator, qualification and latest messages.
- PUT /marketing/qualification/:id — full replacement of reviewed fields; null means unknown.
- POST /marketing/qualification/:id/outreach — create a local template draft.
- PUT /marketing/qualification/:id/outreach/:messageId — edit a draft using its current revision.
- POST /marketing/qualification/:id/outreach/:messageId/approve — approve a draft.
- POST /marketing/qualification/:id/outreach/:messageId/sent — manually record a previously sent approved message.
- POST /marketing/qualification/:id/outreach/:messageId/discard — discard draft/approved message.

All message state changes use the current revision and lock the creator/message transactionally. No external delivery has taken place when the API returns successfully.

The reversible migration adds the Scout relevance column and qualification/outreach tables. Existing creator and Scout data are retained; older suggestions have no AI relevance score. No additional application dependencies or environment variables are required.
