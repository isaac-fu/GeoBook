# GeoBook

Hotel discovery and demo reservations with separate guest, hotel-operator, and admin frontends. Ordinary destination search and booking work without Mapbox; travel-time search uses isochrone polygons and route matrices.

## Docker setup

Copy `.env.example` to the root `.env` if you do not already have one; preserve existing configuration. From `infra`:

```powershell
docker compose --env-file ../.env up --build -d
```

| App | URL |
| --- | --- |
| Guest | http://localhost:8080 |
| Hotel operator | http://localhost:8081 |
| Admin | http://localhost:8082 |
| API readiness | http://localhost:4000/api/health/ready |
| Local email inbox | http://localhost:8025 |

Docker installs and builds all frontend, API, and worker dependencies. Nginx provides same-origin API proxying. MongoDB, PostgreSQL/PostGIS, and Kafka use health checks. Kafka uses KRaft, without ZooKeeper. API startup automatically applies additive SQL migrations to existing databases. Keep existing volumes; do not remove them to update the schema.

GeoBook defaults to host port 5433 to coexist with another PostgreSQL installation on 5432. `POSTGRES_PORT` controls this mapping. Containers still connect to `postgres:5432`; host-run Node processes use port 5433 in `DATABASE_URL`. Password-authentication errors mean the configured credentials do not match the instance being reached. Changing Compose's initial password does not reset an existing database volume's password.

Set `MAPBOX_TOKEN` in the root `.env` and recreate the API for live travel estimates. The token stays on the server.

## Try the complete demo

1. Register a guest account, open a featured demo property, and select future dates and guests.
2. Check availability, select a room, and review the server-calculated total.
3. Reserve the explicitly labeled demo room. When Stripe sandbox is configured, complete test checkout to confirm it. No real accommodation is reserved.
4. Open **My bookings** to view or cancel it before check-in. **Updates** shows Kafka-delivered booking/cancellation notifications.
5. Save favorite hotels and manage your name/password under your account.

Startup seeds **Demo Harbor House** (San Francisco), **Demo Park House** (New York), and six **Demo Seoul** properties near Myeongdong, Hongdae, Gangnam, Jongno, Itaewon, and Jamsil. Each has three physical rooms: 24 total, including 18 in Seoul. All demo prices are fictional USD rates, including Korea. Reseeding is insert-only and preserves edits. Imported real OSM hotels remain discovery-only without connected supplier inventory.

On port 8081, register an operator account, create a property, and add rooms with capacity and rates. Edit descriptions, amenities, attributed/licensed photo URLs, publication status, room availability blocks, and rates; view your reservations. Each inventory row represents one physical room, not a room-type allocation. Set a room type (for example, King suite), then edit the room to add up to ten optional rate plans with a nightly supplement, breakfast inclusion, and minimum stay. Room only remains available at the base rate; all demo plans retain free cancellation before check-in. Operator-created inventory is also demo inventory.

To manage the built-in properties, optionally set `DEMO_PASSWORD` (at least 12 characters) **before their first seed**, then sign in as `demo.owner@geobook.test`. Reseeding never resets an existing account's password. Otherwise, register your own operator account and create your own property.

Admin registration is not public. After API startup, from `infra` in PowerShell:

```powershell
$env:ADMIN_EMAIL = Read-Host 'Administrator email'
$adminSecret = Read-Host 'Administrator password (at least 12 characters)' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $adminSecret).Password
docker compose exec -e ADMIN_EMAIL -e ADMIN_PASSWORD api npx tsx scripts/bootstrap-admin.ts
Remove-Item Env:ADMIN_PASSWORD
Remove-Item Env:ADMIN_EMAIL
```

An existing account must supply its matching password before promotion. The admin portal shows users, booking totals, pending events, and property moderation. Operators cannot override admin suspensions.

## Implemented core

- Destination search across name, city, province/state, and country; pagination, price sorting/filtering, and date/guest availability filtering.
- Hotel profiles, descriptions, amenities, licensed photo attribution, verified-stay reviews, favorites, and checkout.
- Registration/login/logout, salted scrypt password hashes, hashed server-side sessions, HttpOnly cookies, request-origin checks, password rotation, and role/ownership checks.
- Transactional bookings with server-calculated prices, room locking, a PostgreSQL overlap exclusion constraint, idempotency keys, and cancellation.
- Room type labels and per-room rate plans with breakfast, minimum stays, server-calculated supplements, and immutable booked plan details. Plans share the physical room’s inventory.
- Email verification and password recovery with hashed, expiring single-use tokens, resend cooldowns, and session revocation on password reset.
- One review per completed confirmed stay.
- Transactional outbox → Kafka → persistent in-app notifications with duplicate-event protection.
- Separate guest, operator, and admin applications.

MongoDB stores hotel content and geography. PostgreSQL stores accounts, sessions, rooms, blocks, bookings, favorites, reviews, notifications, and outbox events.

This is a local development MVP. Bookings and prices are demo data; live payment processing, taxes, supplier settlement, and outbound booking email/SMS are not implemented. Stripe sandbox checkout supports payment-required inventory holds and background recovery. Account verification and password recovery use SMTP with a local Mailpit inbox in Compose. Production needs managed secrets, HTTPS/secure cookies, restricted database access, and durable operations. Compose uses local HTTP and development credentials.

## Hotel catalog

Bundled OSM location files contain 176 records: Midtown Manhattan (60), San Francisco (20), Los Angeles (20), San Diego (20), Buffalo (18), Albany (8), and central Seoul (30). These are central-city samples, not complete regional coverage. From `infra`:

```powershell
docker compose exec api node --experimental-strip-types scripts/import-hotels.ts data/osm-midtown.json --apply
docker compose exec api node --experimental-strip-types scripts/import-hotels.ts data/osm-california-new-york.json --apply
docker compose exec api node --experimental-strip-types scripts/import-hotels.ts data/osm-seoul.json --apply
docker compose exec api node --experimental-strip-types scripts/verify-catalog.ts
```

Existing IDs are skipped to preserve edits. Omit `--apply` for validation only. Imports are explicit maintenance tasks, never startup or guest-search side effects. Search city names, “California”, or “New York” after import.

Fresh region samples support `--osm-region=seoul`, `san-francisco`, `los-angeles`, `san-diego`, `buffalo`, `albany`, and `midtown`. `OVERPASS_URL` selects an optional public query server; servers can be temporarily unavailable. For host-run commands, prefix script/data paths with `services/api/`. Search “Seoul”, “South Korea”, or “KR” after importing. Enable discovery mode and include unknown rates to see imported properties in travel search.

Schemas validate geography, coordinates, nullable rates, descriptions, ratings with provider attribution, amenities, licensed images, and provenance. MongoDB has a 2dsphere index. OSM supplies locations, not live rates, inventory, photographs, or reviews; missing content is labeled. Preserve catalog NOTICE files and attribution to © OpenStreetMap contributors under [ODbL](https://www.openstreetmap.org/copyright). Separate OSM elements may describe the same physical property and require reconciliation.

## Elasticsearch hotel search

The guest destination box offers autocomplete after two characters, waits 300 ms before requesting suggestions, and cancels stale requests. **Best match** uses typo-tolerant matching, prefix completion, and boosted hotel/place matches. Queries can span fields, such as “Harbor California”. Lowercase and ASCII-folding analysis supports case/accent-insensitive matching. Natural-language interpretation is an explicit review action described below.

### Facets and reviewed natural-language search

**Natural-language travel search:** try `hotels within 20 minutes of Central Park, New York by walking or public transit under $150`. Review the budget, modes, direction, and hotel filters, then choose **Choose travel location**. Select the exact place from location matches or enter coordinates. This opens standalone travel search without requiring a hotel profile first. No location is selected automatically, and the request/place remain in page memory only; refreshing the travel page asks you to start again.

`or` selects any mode; `and` requires every selected mode to meet the budget. `of`/`to` ranks hotel → anchor journeys; `from` ranks anchor → hotel journeys. Budgets are 1–60 minutes and retain exact values such as 20. If modes are omitted, choose them on the travel form. Prices, amenities, ratings, dates, and guests carry over; without dates the form is in discovery mode and does not claim room availability. An explicit price budget excludes unknown rates by default. Candidate geography is determined by the confirmed anchor and the visible discovery radius.

Transit still requires `OTP_GRAPHQL_URL` with suitable schedules and a future departure time selected in the travel form. If unavailable, the app keeps the requested transit mode and explains the problem; remove it explicitly to search other modes. Walking requires Mapbox routing credentials. Place-search coverage restrictions still apply (including Seoul); exact coordinates provide a fallback. After checking these choices, press **Find stays** to route and rank hotels. Transit rings remain unsupported; walking/cycling/driving contours retain their existing behavior.

Conversational searches now accept “find me a hotel in…”, “up to”, “at most”, “no more than”, comma-separated USD budgets, and amenity synonyms such as wireless internet, swimming pool, and fitness center. Review scores can specify a scale, for example `rated 4.5/5`. Quote property names (`"The Pool Hotel" under $200`) to protect their words from interpretation; destination names such as The Hague keep their articles.

**Relative dates:** `today`, `tonight`, or `tomorrow` plus `for three nights` becomes an explicit date range. The browser sends its local calendar date as `referenceDate`; API callers omitting it use the server's current UTC date. Without a stay length, one night is proposed with a visible warning. Invalid/conflicting dates and stays over 90 nights require correction. Booking restrictions still apply, including the restriction on same-day payment-required bookings.

**Edit before applying:** the review panel exposes dates, guests, minimum/maximum nightly prices, minimum rating, and amenities. It shows existing filters that will remain active. Exclusions, alternatives using “or”, total-stay budgets, star classifications, child ages/multiple rooms, proximity, and ambiguous weekends are preserved for manual correction. “Free parking” filters for parking presence and warns that its cost must be checked separately. Queries can contain up to 256 characters; this is still a rules-based parser rather than unrestricted language understanding.

For a query such as `hotels in Seoul under $150 with wifi for 2 guests`, review the proposed **Seoul / $150 / Wi-Fi / 2 guests** criteria and click **Apply & search**. This submits the parsed destination and filters immediately; it does not search the full sentence as a hotel name. The frontend also accepts older interpretation responses that omit the recognition flag. Rebuild both API and frontend containers together when updating search behavior.

Destination and travel result cards display the catalog rating normalized to `/10`, review count, and provider. Missing, invalid, or zero-review ratings show **Not yet rated**; sample OSM listings are not assigned fabricated scores. These cards use the same published rating used by catalog filtering and sorting.

Submitting a query now automatically opens the review panel when structured language is recognized; ordinary names still search directly. Supported additions include `between $100 and $200`, `above $100`, `for two guests` (one through ten), `cheapest first`, `most expensive`, `highest rated`, and `name A-Z`. Reversed ranges and invalid calendar dates are flagged; foreign-currency budgets and negation preserve the original text for manual correction. Use **Search original text instead** to bypass interpretation. Applied criteria remain editable, including minimum/maximum nightly USD. This remains a bounded rules-based parser, not a general language model.

Elasticsearch snapshots now index destination aliases: Seoul can match `서울`/`서울특별시`, South Korea can match `대한민국`/`한국`/`Republic of Korea`, and NYC/SF/LA match their respective cities. MongoDB fallback recognizes these aliases too. The next snapshot rebuild detects the schema version automatically; existing indices continue to serve searches until the alias switches to the new snapshot.

Result toolbars support ascending/descending price, published rating, and hotel-name sorting. Destination search also supports relevance; travel results add multi-modal travel time and route distance. Changing the result sort reruns the query (and resets destination pagination), so ordering applies before page/result limits. Unknown prices and ratings remain last in both directions, with hotel ID as the stable tie-breaker. Travel price sorting uses the freshly checked available-room quote when dates are supplied. Travel time/distance compare each hotel's best eligible mode even in descending order. Travel sorting needs an anchor and selected modes, so it lives in Explore travel times. The travel form also exposes amenity and rating filters.

API sorting uses `sortOrder=asc|desc` alongside destination `sort=relevance|price|rating|name` or travel `sortBy=duration|distance|price|rating|name`. Elasticsearch's next automatic snapshot adds the normalized rating field; an immediate rebuild is available through the indexer command below.

The home page supports Wi-Fi, parking, pool, breakfast, gym, and accessible amenity filters, plus minimum published ratings normalized to 0–10. Multiple amenities require all selections. Unknown amenities do not count as present; missing ratings/review counts do not qualify for a rating threshold. Ratings here use the catalog's attributed rating, not a live aggregation of GeoBook reviews. Counts represent all current matches, not only the page and not predicted counts after removing a filter. They include current visibility, selected filters, and date/guest eligibility. Counts are omitted beyond 10,000 matches. If Elasticsearch cannot produce complete facet results, search visibly falls back to MongoDB literal matching.

Select **Interpret a natural-language search**, for example `hotels in Seoul under $150 with wifi for 2 guests rated 8+`. The deterministic parser proposes destination, nightly USD limit, guests, amenities, and rating. Explicit dates use `YYYY-MM-DD to YYYY-MM-DD`. Review the proposal, edit its destination if needed, and click **Apply & search** to submit the parsed destination and filters immediately. No LLM or extra API key is needed. Negation is preserved without interpreting it; ambiguous weekend dates, attraction proximity, and arbitrary language are not inferred. Unsupported phrases remain visible for correction. All applied values are validated again by normal search.

API: `POST /api/hotels/interpret` with `{ "text": "..." }`; `GET /api/hotels` accepts `amenities=wifi,pool`, `minRating=8`, and `facets=true`. Travel search accepts the same amenity keys as an array and `minRating` as a number.

```mermaid
flowchart LR
  M[(MongoDB hotel catalog)] -->|scan every minute| I[Search indexer]
  I -->|build and validate snapshot| E[(Elasticsearch)]
  G[Guest destination search] --> A[API]
  A -->|current visibility and price eligibility| M
  A -->|date and guest availability| P[(PostgreSQL)]
  A -->|rank eligible hotel IDs| E
  E -->|ordered IDs| A
  A -->|read current hotel details| M
  A --> G
```

MongoDB remains the hotel source of truth. Elasticsearch contains only public searchable names/geography, hotel IDs, and starting prices, not accounts, bookings, images, or payment data. PostgreSQL continues to decide room availability; Elasticsearch never confirms a reservation.

### Start and rebuild

From `infra`, run:

```powershell
docker compose --env-file ../.env up --build -d
docker compose logs --tail=50 search-indexer
```

Compose starts Elasticsearch and a separate `search-indexer` process using the API image. Initial indexing runs once the API and Elasticsearch are ready. Normal searches fall back to MongoDB until the first index is available. Re-run a sync immediately after a catalog import if you do not want to wait for the next scheduled scan:

```powershell
docker compose exec search-indexer node dist/search-indexer.js --once
```

The indexer scans MongoDB in stable ID order and hashes the searchable fields. An unchanged catalog needs no writes to Elasticsearch. For a change it creates a fresh versioned index, submits batches of 500 hotels, checks bulk failures, refreshes the index, and verifies its document count. Only then does it atomically switch the `geobook-hotels` alias. A failed build leaves the old alias untouched; a PostgreSQL advisory lock prevents concurrent indexers from racing. Successful rebuilds keep the current and previous snapshots and remove older snapshots generated in this namespace. Failed snapshots are cleaned up on a later successful rebuild.

Imports, operator updates, visibility changes, price changes, and deletions are discovered on the next scan. This deliberately uses periodic reconciliation rather than Kafka/change streams: MongoDB is standalone in the current Compose setup, and direct imports do not produce Kafka catalog events. Kafka remains responsible for booking notifications. A future incremental indexer can use a transactional event/change-stream pipeline while retaining this rebuild path.

### Query process and failure behavior

1. Validate the destination, dates, guest count, sort order, and price range.
2. Read eligible active hotel IDs from MongoDB, intersecting PostgreSQL availability when dates are provided.
3. Send those IDs as a filter with fuzzy/prefix text queries to Elasticsearch. No raw query-string syntax from the browser is executed.
4. Read current hotel documents from MongoDB in the returned ranking order and recheck visibility/price filters.
5. Return 20 results per page with `meta.searchEngine` and `meta.degraded`. Missing/unavailable indices, timed-out or incomplete search results fall back to the existing literal MongoDB search; the UI explains the reduced matching behavior.

New hotels, renamed destinations, and price **ordering** can lag by one scan plus indexing time. Current displayed prices and price eligibility are checked against MongoDB, and booking prices/availability are revalidated transactionally at checkout. A concurrent change can shorten an already-selected results page. This first implementation supports up to 60,000 active hotels and pages 1–500 (Elasticsearch's 10,000-hit window); exceeding the candidate bound uses the basic-search fallback. For a larger catalog, replace full eligibility lists/snapshots with incremental indexing and cursor pagination.

For host-run development, set `ELASTICSEARCH_URL=http://localhost:9200`, `ELASTICSEARCH_INDEX=geobook-hotels`, and run `node --env-file=.env services/api/dist/search-indexer.js` alongside the API. Omitting `ELASTICSEARCH_URL` retains MongoDB-only search. The REST adapter uses Node fetch, bounded requests, and optional `ELASTICSEARCH_API_KEY`; no search credentials reach the browser.

Elasticsearch's Compose service has a 1 GB memory limit and publishes port 9200 on loopback only. Its unauthenticated single-node configuration is for local development; remote deployments must configure Elasticsearch authentication/TLS and separate read/indexing permissions. The default health check allows yellow because there is only one node.

### Verify

`npm run build` and `npm --workspace services/api test` cover compilation, safe query construction, privacy projection, failed-index retention, live-data hydration, and API fallback. With Elasticsearch running, execute the real-engine smoke suite from `infra`:

```powershell
docker compose exec api node test/search-integration.cjs
```

It creates an isolated random test alias, exercises typo/prefix/accent matching, geographic search, sorting, eligibility, deletion, and atomic replacement, then removes its own indices. It uses fixture MongoDB/PostgreSQL adapters, so it does not change application catalog or booking data. The suite requires Elasticsearch but no Stripe credentials.

Implementation references: [search-as-you-type mappings](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/search-as-you-type), [multi-match queries](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-multi-match-query), and [atomic alias changes](https://www.elastic.co/docs/manage-data/data-store/aliases).

## Travel UI

Open **Explore travel times** on a hotel profile. The map supports place/address search, anchor selection, coordinates, dates, guest counts, room-price budgets, walking/cycling/driving modes, any/all matching, distance/time ranking, and nested shaded isochrone polygons with minute labels. The teal hotel pin stays fixed; the orange travel anchor moves when you select a place, click the map, or edit coordinates. Layer toggles do not request new routes. Changing criteria clears stale results. Live estimates require Mapbox and are never fabricated.

**Availability-aware search:** “Only hotels with available rooms” is enabled by default. Select check-in/check-out, the number of guests sharing one room, and a maximum nightly room price in USD. The API excludes overlapping confirmed bookings, room blocks, inactive rooms, unpublished/suspended properties, and insufficient capacity using PostgreSQL before requesting matrices. It selects the cheapest eligible rate plan per hotel within the budget, respecting minimum-stay requirements. The displayed nightly rate and total come from available rooms, not the potentially stale catalog starting price. It checks availability again after routing and the booking transaction checks it again when confirming; travel results do not hold rooms.

Each result shows eligible room count, nightly price, whole-stay total, and travel estimates. **View hotel & choose a room** carries the dates, guests, and nightly budget into the hotel profile. Editing a profile's dates before entering travel search also preserves those selections. The profile still requires an availability check and an explicit room/rate selection before booking.

Turn off the availability checkbox to use **discovery mode**, which can include imported OSM properties without connected room inventory. Dates/guest count are not applied in this mode; the unknown-rate checkbox becomes available. There are currently only a few bookable fictional properties unless you create more inventory through the hotel portal, so an availability search can legitimately return no hotels.

**Location search:** Enter an address, attraction, or venue (include a city for ambiguous names), click **Search places**, then choose one of the matches. This uses the [Mapbox Search Box forward endpoint](https://docs.mapbox.com/api/search/search-box/) through `POST /api/locations/search`; unlike Geocoding v6, it includes points of interest. It uses the existing server-side `MAPBOX_TOKEN`, returns up to five results, biases results near the current anchor, and displays provider attribution. Results and selected-place metadata remain in component memory, are returned with `Cache-Control: no-store`, and are not saved to MongoDB or browser storage. Only stay preferences are saved for profile navigation. Searches are explicit submissions rather than per-keystroke paid requests. Requests have a 10-second provider timeout, validation, a per-process limit of four active requests, and 20 requests per observed IP per minute; a production proxy/multi-instance deployment needs an appropriately configured shared limiter. Provider errors never expose the token.

Missing credentials, no matches, and provider failures have explicit messages; manual map/coordinate selection remains available. Routing still requires Mapbox credentials. Place coverage follows the provider's supported geographies. No live Mapbox search/routing calls are made by the automated tests.

After building, test database-level availability with `node --env-file=.env services/api/test/travel-availability-integration.cjs`. It requires a development PostgreSQL database, creates an isolated schema, tests overlap/blocks/capacity/visibility/price filters plus adjacent dates and cancellation, and removes its own test schema.

## Travel search (implemented API slice)

`POST /api/hotels/travel-search` accepts:

```json
{
  "anchor": [-73.9857, 40.7484],
  "modes": ["walking", "cycling", "driving"],
  "direction": "from-anchor",
  "ringsMinutes": [15, 30, 45],
  "maxMinutes": 45,
  "maxDistanceMeters": 20000,
  "match": "any",
  "sortBy": "duration",
  "minPrice": 0,
  "maxPrice": 300,
  "limit": 20
}
```

Coordinates use longitude, latitude. `from-anchor` means anchor → hotel; the default `to-anchor` means hotel → anchor. Rings must increase, contain at most four values, and end at maxMinutes (up to 60). They are reachable-area polygons, not circular distance buffers.

The API returns GeoJSON contours per mode, each hotel's duration in seconds and distance in meters per mode, bestMode, score, and search metadata. `any` accepts a hotel if one selected mode meets both budgets; `all` requires every selected mode to meet both. The best eligible mode supplies the score in either case. Distance sorting uses distance along the provider's fastest route, not the shortest possible route. Unreachable routes remain null and cannot qualify a hotel.

Outbound searches prefilter MongoDB hotel GeoJSON points with the outer contour using a 2dsphere index, then calculate matrix estimates in batches of 24 hotels plus the anchor. Contours are approximate: this mode ranks the candidates admitted by those polygons. Inbound searches do not use outbound contours to exclude hotels, because route direction matters; returned contours are explicitly labeled outbound context. Matrix results enforce the final budgets.

Discovery uses an explicit spherical radius (`radiusKm`, default 50, range 1–200) around the anchor in both directions. It evaluates up to 480 matching hotels (previously 120), or 60 when transit is selected. All admitted candidates are routed before ranking; results are not an arbitrary nearest-hotel shortlist. Oversized searches return 422 and ask for a smaller radius or narrower filters. This ranks within the declared radius, not globally. Two searches may run concurrently per API process, with six requests per observed IP per minute; production still needs shared rate limits. Optional `checkIn`, `checkOut`, and `guests` apply live availability before the candidate limit; both dates are required together, stays may not start in the past, and the maximum stay is 90 nights. Responses include `meta.availabilityApplied`, `meta.stay`, `meta.checkedAt`, and an `availability` quote per ranked hotel when dates are supplied.

Routing-only caches are bounded, in memory, and expire after 60 seconds. Identical concurrent requests share work; network failures are not retained. Keys preserve exact coordinates, road mode, matrix direction/order, contour budgets, and transit departure time. Hotel content, room availability, and booking decisions are never cached by this layer. Restarting the API clears caches. Separate replicas do not share cache entries. Road matrices retain Mapbox's 24-hotels-plus-anchor batching. Large uncached multi-mode requests can still hit provider quotas and return an explicit error.

### Optional walking + public transit

Set `OTP_GRAPHQL_URL` to an **OpenTripPlanner 2 GTFS GraphQL** endpoint supporting the `plan` query, such as `http://host.docker.internal:8801/otp/gtfs/v1` for an OTP server you run on host port 8801. Set `OTP_TIMEZONE` to the graph's IANA timezone (`Asia/Seoul` for Seoul). Recreate the API after changing environment variables. OTP and a licensed, current regional OSM/GTFS graph are **not bundled**; an endpoint without appropriate coverage/schedules cannot produce Seoul transit results. This adapter targets the documented legacy `plan` schema, which OTP now deprecates in favor of `planConnection`; validate compatibility when upgrading your OTP deployment.

The travel form enables **Walking + public transit** only when an endpoint is configured. Choose a future departure time (within 90 days), entered in your device's local timezone and sent as an ISO instant. The API converts it into the graph's local date/time. OTP returns combined walking and transit itineraries; total time includes initial waiting, transfers, and all legs. Earliest arrival among returned itineraries is selected, with its total route distance. A walking-only itinerary is not labeled transit. Click a result's hotel name to inspect its leg modes/distances. Coverage failures are reported, never approximated with driving speeds.

Transit-only search does not require Mapbox routing. Mixed searches still use Mapbox for road modes. Transit has no isochrone polygons in this implementation; whenever transit is selected, road contours are visual context only and cannot exclude its candidate hotels. Matrix/itinerary totals enforce final time and distance budgets. Departure-time road traffic and multiple travel anchors remain future work.

Provider contracts: [Mapbox Matrix profiles/limits](https://docs.mapbox.com/api/navigation/matrix/), [OTP plan query](https://docs.opentripplanner.org/api/dev-2.x/graphql-gtfs/queries/plan), and [OTP itinerary legs](https://docs.opentripplanner.org/api/dev-2.x/graphql-gtfs/types/Itinerary). Tests inject provider fixtures; no live Mapbox/OTP routing was verified.

For Seoul anchors, manual map/coordinate selection works independently of place lookup. Mapbox's [documented Search Box coverage](https://docs.mapbox.com/api/search/search-box/#supported-geographies) does not list South Korea, so Seoul attraction/address lookup is not guaranteed by the current provider.

Hotel documents require `priceFrom` and `location: { type: "Point", coordinates: [longitude, latitude] }`. Set MAPBOX_TOKEN in the environment (Compose passes it through); credentials stay on the server. Run `npm install`, `npm --workspace services/api run build`, and `npm --workspace services/api test`.

## Development and checks

Use Node 22+ and the root workspace lockfile:

```powershell
npm ci
npm run build
npm --workspace services/api test
node --env-file=.env --import tsx services/api/src/server.ts
```

Run `npm run dev:guest`, `npm run dev:hotel`, and `npm run dev:admin` in separate terminals (ports 5173–5175). Vite proxies to port 4000; `API_PROXY_TARGET` overrides this. Run the built worker with `node --env-file=.env services/worker/dist/worker.js`.

After building, integration checks create random PostgreSQL schemas and MongoDB databases and clean up their own data:

```powershell
node --env-file=.env services/api/test/integration.cjs
node --env-file=.env services/api/test/notifications.cjs
```

The first requires PostgreSQL and MongoDB and tests migration reruns, authentication, ownership, an eight-request booking race, idempotency, cancellation, availability blocks, rate-plan pricing/minimum stays/shared inventory, booked-term snapshots, reviews, moderation, password rotation, verification links, recovery expiry/replay, concurrent password resets, and sandbox payment creation/webhooks/refunds. The second also requires Kafka and a built worker; it verifies outbox delivery and duplicate handling with an isolated topic/group. Use a local development database account with schema creation permission, never production.

## Payment holds and background recovery

With Stripe configured, new reservations require test payment by default. A reservation starts as `pending_payment` and blocks its room for 15 minutes. Opening checkout once sets a fixed 35-minute deadline; retries do not extend it. Verified payment changes the reservation to `confirmed` and emits one confirmation event. Returning from Stripe alone never confirms payment. My bookings shows hold countdowns and refreshes pending reservations automatically. These are inventory holds, not card authorization holds: checkout collects a sandbox payment.

Without Stripe credentials, demo reservations confirm immediately. Set `PAYMENT_REQUIRED=false` to retain optional checkout with configured credentials. Existing confirmed reservations stay confirmed. Payment-required reservations must start after today, and each account may have at most five unresolved holds/cancellations.

1. Set `STRIPE_SECRET_KEY` to a Stripe sandbox `sk_test_...` key. Live keys are rejected at startup.
2. Forward sandbox events with the Stripe CLI:

   ```powershell
   stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,refund.created,refund.updated,refund.failed,charge.refunded --forward-to localhost:4000/api/payments/webhook
   ```

3. Set `STRIPE_WEBHOOK_SECRET` to the listener's signing secret and recreate the API and `payment-reconciler`. Keep both credentials server-side. `PUBLIC_APP_URL` controls the return destination (port 8080 for Docker, 5173 for Vite).
4. Create a future demo reservation, open checkout, and use [Stripe's documented test payment details](https://docs.stripe.com/testing). Return to My bookings to see confirmation after webhook delivery or background recovery.
5. Cancel before check-in to close unpaid checkout or refund the test payment. The API first saves `cancel_pending`, then contacts Stripe. A pending refund or outage returns HTTP 202; recovery continues without keeping the browser open. The room remains blocked until closure/refund is verified.

The API charges the saved server-calculated total, verifies raw-body webhook signatures, checks reservation/amount/currency/test mode, and retrieves current provider state to handle duplicate and reordered events. Checkout creation and refunds use stable idempotency keys. A persisted checkout intent recovers a lost creation response; after 23 hours, bounded provider-history lookup can recover exactly one matching session. Missing or ambiguous results require operator reconciliation; recovery never creates another session beyond that cutoff. One checkout is allowed per reservation. Expired unpaid checkout releases a payment-required hold; a new reservation is needed to try again. Legacy optional-payment reservations retain their confirmed status. Totals above 99,999,999 cents are rejected.

Compose runs `payment-reconciler` separately from the API. It polls every 15 seconds, processes up to 25 due records per batch, and uses PostgreSQL row locks to coordinate with API requests, webhooks, and other workers. Retry state survives restarts. Transient failures back off from 30 seconds to 15 minutes; 12 failures or a permanent mismatch moves the payment to operator review. Pending refunds retry every minute. The admin portal's payment recovery queue shows errors, attempts, and last check, with an authorized retry action. Retry never forces a payment successful or releases uncertain inventory.

Unopened holds expire locally. Open sessions must be closed through Stripe before release; if payment wins the expiry race, the booking confirms instead. Stripe outages can therefore keep inventory blocked beyond the displayed deadline. Late payments on terminal reservations are refunded without resurrecting the booking. Payment confirmations and booking events commit in one transaction, and the exclusion constraint protects `confirmed`, `pending_payment`, and `cancel_pending` stays.

From `infra`, rebuild and start the services:

```powershell
docker compose --env-file ../.env up --build -d
docker compose logs --tail=100 payment-reconciler
```

For host development, run `node --env-file=.env services/api/dist/payment-reconciler.js` after building; add `--once` for one recovery batch. Keep the worker running for automatic expiry and refunds. If a record needs review, inspect its Checkout/refund state in Stripe before retrying. Do not delete payment records or reset idempotency keys to release inventory.

Integration tests use an injected fake provider and signed test webhooks without contacting Stripe. Hosted checkout still requires a manual sandbox run with your credentials. Paid payments are also polled for manual refunds. Refund webhooks schedule authoritative reconciliation; a full manual refund updates payment status without cancelling an already-confirmed reservation. Taxes, production payments, and external monitoring/alerts remain future work.

Payment checkout, cancellation, and admin retry requests share a PostgreSQL-backed limit of 30 requests per minute per user and per source IP. Eight in-flight payment HTTP requests are admitted per API process; three PostgreSQL advisory-lock slots bound provider transactions across API and recovery processes. Excess work returns a retryable 503; lock waits are limited to two seconds. Provider calls still hold transactions inside those bounded slots. Behind a proxy, source-IP limits use the directly connected address unless trusted proxy handling is deliberately configured. Checkout return URLs are saved with new intents so retries retain the original creation parameters.

Provider references: [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment), [webhook verification](https://docs.stripe.com/events/manage-webhook-endpoints), and [refunds](https://docs.stripe.com/api/refunds/create).

### Payment security and recovery

Webhook receipts are committed in PostgreSQL together with payment updates. Concurrent deliveries of the same event are processed once; unsuccessful processing rolls back the receipt so Stripe can retry. Signed but unrelated Checkout events are acknowledged without changing bookings. Direct-account test events only are accepted; live and Connect events are rejected. Raw-body signature verification includes the Stripe SDK's timestamp tolerance. Redirects are restricted to HTTPS on `checkout.stripe.com`.

A webhook arriving after a lost checkout response can recover the session through the original persisted idempotency key, without requiring the guest to click again. For intents older than 23 hours, recovery searches provider history instead of recreating checkout; unmatched or ambiguous histories require operator reconciliation; do not delete them or replace the key blindly. Event receipt rows contain identifiers/timestamps only, not full payment payloads.

Cancellation checks the complete paginated refund history (up to 1,000 refunds, then stops for reconciliation), counts successful refund amounts including manual refunds, and requests only the outstanding balance. A partial refund with matching metadata is not treated as a full refund. Pending refunds prevent room release; failed/cancelled refunds use a new idempotency generation based on the observed refund history, with operator review after three terminal GeoBook refund failures. A lost successful refund response is recovered from provider history on retry. Cancellation intent commits before the provider request; final `cancelled` status commits only after a full refund or verified unpaid closure. The worker retries pending cancellation/refund requests automatically.

Run the PostgreSQL-only regression suite after building the API:

```powershell
node --env-file=.env services/api/test/payments-integration.cjs
node --env-file=.env services/api/test/payment-holds-integration.cjs
```

It creates and removes a randomly named test schema and uses an injected Stripe fake, exercising concurrent delivery/checkout, signature rejection, failed transaction retries, lost provider responses, partial/pending refunds, unpaid expiry, and the idempotency retention cutoff. No Stripe credentials or MongoDB are needed. Use a development database with schema creation permission. This does not replace a manual Stripe sandbox checkout/webhook test before deployment.

## Account email and password recovery

Compose captures account emails in [Mailpit](http://localhost:8025); messages are not delivered to external inboxes. After registration, open **Your account → Send verification email**, open the captured message, and confirm the link. Verification records email ownership but does not yet gate demo bookings or operator access. Existing accounts remain usable and initially show unverified.

Use **Forgot password?** in the sign-in dialog, then open the reset link and choose a password of at least 12 characters. Reset links expire after 30 minutes; verification links expire after 24 hours. Both are single-use, and resending after the one-minute cooldown replaces the previous link of that kind. Password reset signs out every existing session. A normal password change also invalidates outstanding reset links.

For host-run development, configure SMTP using the entries in `.env.example` and set `PUBLIC_APP_URL=http://localhost:5173/`. Docker defaults to the guest portal on port 8080. Links use this configured address, never a browser-supplied host; all three portals support the link pages. Host SMTP defaults to localhost:1025. External SMTP can be configured for a host-run API with `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `SMTP_USER`, `SMTP_PASSWORD`, and `MAIL_FROM`; Compose deliberately routes to Mailpit.

Recovery returns a generic 202 response before looking up the account or delivering mail. Delivery runs in the API process; it is not a durable job queue, and requests interrupted by a restart must be retried. SMTP failures invalidate the undelivered token and log a generic error without credentials or links. Per-IP limits are process-local; production needs shared limits and durable delivery. API tests inject an in-memory mail capture so they never send external email.

Implementation references: [Nodemailer SMTP](https://nodemailer.com/smtp) and [Mailpit Docker setup](https://mailpit.axllent.org/docs/install/docker/).

## Room rates API

Operator room create/update requests accept `roomType` and `ratePlans` (up to ten entries). Each plan has a stable UUID `id`, `name`, integer `additionalNightlyCents` (0–10,000,000), `breakfastIncluded`, and `minNights` (1–90). Updating a room replaces its plan list. The base room-only plan always has ID `standard`.

Availability returns eligible `rates` for each room, with `nightlyCents` and `totalCents`. Send the chosen `ratePlanId` and `expectedTotalCents` when booking; omitting the plan selects `standard` for compatibility. The API checks the plan and price while holding the room lock. Bookings preserve room type, plan name, breakfast, and total even after an operator changes or removes the plan. Existing rooms/bookings receive standard defaults through additive migration `003_room_rates.sql`.

## Next milestones

Stripe sandbox checkout, payment-required inventory holds, durable payment recovery, verification/recovery email, and supplemental room rate plans are implemented. Further extensions: durable email delivery, shared rate limits, pooled room-type inventory, seasonal pricing, and different cancellation policies.
Search facets, reviewed natural-language parsing, bounded 480-candidate travel discovery, routing caches, and optional OTP walking-plus-transit integration are implemented. Suggested next milestones:
1. Provision a Seoul transit graph and verify real itineraries, then add a South Korea-capable anchor place provider.
2. Shared provider quotas/caches and durable email delivery with operational monitoring.

