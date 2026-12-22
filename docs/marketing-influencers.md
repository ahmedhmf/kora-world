# Marketing Intelligence — M1/M2

Marketing → Influencer Database is the manual creator workspace. It does not use external APIs, scrape social platforms, schedule work, send outreach or incur AI costs.

## Access
- Admins and employees can view and manage creators.
- Accountants must be explicitly granted the new Marketing permission in Employees → Edit user. It defaults to off.
- Suppliers and unauthenticated users cannot access the API or workspace.

## Data and behavior
- A creator has a country code (default EG in the form), optional city, category, publicly listed business email, notes and collaboration status.
- Each creator can have up to 20 platform profiles. Platform and normalized handle are globally unique; handles are stored lowercase without a leading @.
- Follower counts may be null (unknown); zero is a valid observation.
- Verification is a manual assertion, not an automated fact check. To mark a profile verified, provide a public evidence URL and confirm the checkbox. The server records a timestamp; changing profile details in the UI clears the checkbox. To preserve verification on unchanged profiles, save without changing the evidence or metrics.
- Editing a creator replaces its editable aggregate, preserving profile IDs for unchanged platform/handle pairs. Removing a creator permanently deletes its profiles. Avoid entering non-public contact details or private information.

## API
All endpoints require authentication and the above role access.
- GET /marketing/influencers — offset/limit (default 25, maximum 100), search, status, country, platform, verification (verified/unverified), minFollowers, maxFollowers. Profile filters apply to the same profile.
- GET /marketing/influencers/:id
- POST /marketing/influencers
- PUT /marketing/influencers/:id — full creator form, including its profiles
- DELETE /marketing/influencers/:id — 204

The reversible TypeORM migration adds only the two marketing tables and indexes. Existing startup migration selection automatically includes it. Run the existing API and web CI builds/tests before merging.

M3–M5 build on this module with agent configuration, runs, discovery and estimated spend limits. See [Influencer Scout](marketing-scout.md). See [Qualification & Outreach](marketing-qualification-outreach.md) for M6/M7 reviewed ranking and manual outreach drafts. Automated sending is not implemented.
