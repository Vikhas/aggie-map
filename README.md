# Aggie Map

**A live 3D map of UC Davis that plans the gap between your classes.**

Type *"45 min between Wellman and Kemper, walking, hungry"* and Aggie Map shows which food stops really fit, minute by minute, with the route drawn on a 3D campus. Around that planner it brings together the rest of campus life: events and free food, dining commons, Unitrans buses, a campus guide chat, friends on the map, and one-tap safety numbers.

**Live:** https://aggiemap.vikhas.com · **A normal class day** (campus food is closed for winter break): https://aggiemap.vikhas.com/?at=2027-01-06T12:10

![A 45-minute plan from Wellman Hall to Kemper Hall](docs/plan.png)

Built in December 2026 for the Fireworks Ultra-fast Buildathon with Fireworks Nexus (Nexus Auto).

---

## Contents
- [The problem](#the-problem)
- [Features](#features)
- [The design rule: AI reads, code decides](#the-design-rule-ai-reads-code-decides)
- [Architecture](#architecture)
- [3D rendering](#3d-rendering)
- [Interface design](#interface-design)
- [Privacy, safety and abuse limits](#privacy-safety-and-abuse-limits)
- [Run it](#run-it)
- [Host it](#host-it)
- [Data and how to refresh it](#data-and-how-to-refresh-it)
- [Limits](#limits)
- [Credits and disclosures](#credits-and-disclosures)

## The problem
A UC Davis student with 45 minutes between classes has to check several places to decide what to do: opening hours (many change by quarter and close for breaks), walking or biking time between buildings, the Unitrans schedule, Aggie Life for events, and the dining pages. Most people give up and go to the closest place, or arrive late. Aggie Map answers the question in one sentence and shows the answer on a map, using only checked hours and real distances.

## Features

**Plan a gap.** One sentence in, a plan out: where to go, when you'll get there, how long you'll be there, and when you'll reach your next class, with at least 5 spare minutes. Change the start, time or travel mode and it replans without another AI call.

**Campus life, from the dock at the bottom of the map:**

| Panel | What it does | Where the data comes from |
|---|---|---|
| Events and Free food | Upcoming events pinned on their buildings; search; Today / This week / 30 days; free-food filter | Aggie Life public RSS; free food from the feed's own flag, topic tags from Nexus |
| Dining | Hours, closures (such as winter break) and posted menus for Segundo, Tercero, Cuarto and Latitude | housing.ucdavis.edu pages |
| For you | Pick interests; Nexus picks events with a one-line reason | Aggie Life events |
| My week | Paste your classes in plain English; every gap of 30+ minutes becomes a swipe card (keep / skip) | Nexus reads the classes; gaps computed in code |
| Ask Aggie | A campus guide chat that flies the map to what it mentions | Code tools: buildings, Unitrans schedule, events, dining, gap planner, safety |
| Friends | Rooms with invite links, live location or a picked spot, custom avatars | In-memory rooms on the server |
| Clubs | Describe an event in a sentence; Nexus drafts it, code suggests venues that fit the crowd | Venue list with capacities |
| Study & gym | Library room booking, the ARC, refill stations | Official links; OpenStreetMap |
| SOS | Tap-to-call UC Davis emergency and support numbers | UC Davis urgent-assistance page |

**The map itself:**
- **Buildings and ground:** 1,039 real buildings and 327 ground areas from OpenStreetMap, plus 14,678 campus trees from the UC Davis Grounds inventory, sized and shaped by species.
- **Moving things:** Unitrans buses move along their routes. About 2,200 walkers, bikes and e-scooters move along the path network.
- **Sky and light:** the weather follows the National Weather Service forecast (clouds, rain, fog), and there is a night mode with lit windows and street lights.

| Ask Aggie (replayed class day) | Events and free food | Weather from the forecast |
|---|---|---|
| ![Ask Aggie answering a bus question](docs/guide.png) | ![Events panel with map pins](docs/events.png) | ![Rain over campus](docs/weather.png) |

| Unitrans buses | Night | People, bikes and scooters |
|---|---|---|
| ![A Unitrans bus card](docs/bus.png) | ![Campus at night](docs/night.png) | ![Walkers and bikes on the Quad](docs/people.png) |

## The design rule: AI reads, code decides
Language models are good at reading messy sentences and bad at being right about the hours of a food truck. So every feature splits the work the same way:

1. **Nexus reads** the user's words, or ranks a list the code already built, and returns small JSON.
2. **Code checks** the JSON against known values. Unknown buildings, event ids, tags, times and venues are dropped or reported, never shown.
3. **Code computes** every time, distance and opening hour shown to the user. The AI never supplies one.

| Feature | Nexus does | Code does |
|---|---|---|
| Gap planner | Turns the sentence into `{minutes, mode, from, to, want, cuisine…}` | Routes on OSM paths, checks hours for the whole visit, adds queue/eat/lock time, keeps 5 spare minutes |
| Event tags | Tags each Aggie Life event from a fixed list of 14 topics and spots free food | Keeps only known tags; caches by event id |
| For you | Picks up to 5 event ids and writes a reason | Accepts only ids that exist |
| My week | Reads pasted classes into days and times | Finds gaps; ideas come from a fixed list with real places |
| Ask Aggie | Step 1 picks a tool; step 2 writes the reply from the tool's result only | Runs the tool; only links present in the result may be cited; bus times are always called "scheduled" |
| Club tools | Drafts title, date, time, size, needs | Validates dates and times; picks venues by capacity |

If Nexus is unreachable, the planner falls back to keyword reading and says so on screen.

### Model settings
| Setting | Value |
|---|---|
| Endpoint | `https://api.fireworks.ai/inference/v1/chat/completions` (OpenAI-compatible) |
| Model | `auto` (Nexus Auto); override with `NEXUS_MODEL` |
| Planner | `temperature: 0`, `reasoning_effort: "none"`, JSON output, 8-second limit (`server/nexus.js`) |
| Campus life | `temperature` 0.2–0.5, JSON output where parsed, 15-second limit (30 s for batch tagging) (`server/ai.js`) |

Every answer shows which model replied and how long it took. On Dec 19, 2026, nine short test requests took 0.7–1.1 s each, all answered by `deepseek-v4p1-flash-1214-ultrafast`; feature calls typically take 1.3–5 s. This was a small test from one machine, not a benchmark.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["UI panels<br/>planner · dock · drawer · SOS"]
    Scene["three.js scene<br/>campus · trees · buses · people · sky · weather"]
    Store[("localStorage<br/>sessionStorage")]
  end
  subgraph Server["Node server (Vite middleware)"]
    Guard["guard.js<br/>per-visitor AI limits"]
    Uni["unitrans.js<br/>/api/unitrans/*"]
    Plan["nexus.js + planner.js<br/>/api/plan"]
    Life["campuslife.js<br/>/api/life/*"]
    AI["ai.js<br/>Nexus client"]
  end
  subgraph Files["Built data (repo)"]
    Campus[("public/campus.json")]
    Paths[("data/paths.json<br/>data/hours.json")]
    Sched[("data/unitrans_schedule.json")]
  end
  Nexus["Fireworks Nexus<br/>model: auto"]
  Ext["Aggie Life RSS · UC Davis Dining<br/>Swiftly GTFS-realtime (optional)"]
  NWS["National Weather Service"]

  UI <--> Store
  UI -- "fetch /api/*" --> Guard --> Uni & Plan & Life
  Plan --> AI
  Life --> AI --> Nexus
  Life --> Ext
  Uni --> Sched
  Uni -.-> Ext
  Plan --> Paths
  Life --> Campus
  Scene --> Campus
  UI -- forecast --> NWS
```

- **No separate backend.** The API is a set of Vite plugins (`configureServer` for development, `configurePreviewServer` for production), so `npm run dev` and `vite preview` both serve the app and the API from one Node process.
- **Keys stay on the server.** `FIREWORKS_API_KEY` (or the Nexus CLI's saved key) and the optional `SWIFTLY_API_KEY` are read server-side only.
- **Built data, not live scraping, for the map.** Python scripts turn raw downloads into compact JSON in local metres, so the browser loads one 1.3 MB file and draws campus without any map service.

### Two request flows
```mermaid
sequenceDiagram
  participant U as Student
  participant B as Browser
  participant S as Server
  participant N as Nexus (auto)
  U->>B: "45 min between Wellman and Kemper, hungry"
  B->>S: POST /api/plan
  S->>N: read the sentence (JSON only)
  N-->>S: {minutes:45, from:"Wellman Hall", to:"Kemper Hall", want:"meal"}
  S->>S: validate → route on paths → check hours → add times
  S-->>B: options, minute-by-minute steps, ruled-out list, model + ms
  B->>B: draw route, fly camera
```

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant N as Nexus (auto)
  B->>S: POST /api/life/guide {messages}
  S->>N: step 1: which tool? (building · next_bus · events · dining · gap_plan · safety · none)
  N-->>S: {"tool":"next_bus","query":"Silo"}
  S->>S: run the tool in code (Unitrans schedule, nearest stops)
  S->>N: step 2: answer using only TOOL RESULT
  N-->>S: reply text
  S-->>B: {reply, tool, fly:{x,z}, model, ms}
```

### API
| Route | Method | Purpose |
|---|---|---|
| `/api/plan` | POST | Gap planner: `{text}`, or `{request}` after editing the fields → plan with options, steps and reasons |
| `/api/unitrans/vehicles` | GET | Bus positions (live GPS with a Swiftly key, otherwise from the schedule) |
| `/api/unitrans/stop?id=` | GET | Upcoming arrivals at a stop |
| `/api/life/events?days=` | GET | Upcoming Aggie Life events with places, tags and free-food flag |
| `/api/life/dining` | GET | Dining commons hours, closures and menus |
| `/api/life/utilities` | GET | Study rooms, ARC, refill stations |
| `/api/life/foryou` | POST | `{interests, note}` → picks with reasons |
| `/api/life/week` | POST | `{classes}` → parsed classes and gap cards |
| `/api/life/guide` | POST | `{messages}` → reply, tool used, place to fly to |
| `/api/life/room` | POST | Create, join, update or leave a friends room |
| `/api/life/club/draft` | POST | `{text}` → event draft and suitable venues |
| `/api/life/club/publish` | POST | Publish a drafted event (session only; poster only in public mode) |

Add `?at=2027-01-06T12:10` (or `?at=08:30`) to any of them to replay that time.

### Project layout
```
aggie-map/
├── index.html              App shell: top bar, planner, rail, dock, drawer, SOS sheet
├── vite.config.js          Registers the API plugins; PUBLIC_HOST for hosting
├── src/                    Browser
│   ├── main.js             Renderer, camera, lights, post-processing, labels, day/night, wiring
│   ├── campus.js           Buildings (merged mesh + window shader), ground, trees, signs
│   ├── traffic.js          Walkers, bikes and scooters on the path graph (instanced)
│   ├── bus.js              Low-poly Unitrans buses
│   ├── unitrans.js         Routes, stops, buses and their cards
│   ├── planner.js          Gap planner panel and route drawing
│   ├── life.js             Dock panels, event/dining/utility pins, friends and avatars, SOS
│   ├── sky.js              Gradient sky dome with clouds and stars
│   ├── weather.js          Forecast-driven cloud shadows, rain and fog
│   └── style.css           Design tokens and all UI styles
├── server/                 Node (Vite middleware)
│   ├── guard.js            Per-visitor and daily limits for AI routes
│   ├── ai.js               Shared Nexus client (key, timeouts, JSON parsing)
│   ├── nexus.js            /api/plan: reads the sentence with Nexus
│   ├── planner.js          The planner itself: routes, hours, times (no AI)
│   ├── campuslife.js       /api/life/*: events, dining, guide, week, rooms, clubs
│   └── unitrans.js         /api/unitrans/*: live or scheduled bus positions
├── scripts/                Offline data builders (Python) and downloaders
├── data/                   Built data used by the server (paths, hours, schedule)
├── public/                 Built data used by the browser (campus.json, unitrans.json)
├── tests/                  node:test suites (no key or network needed)
└── docs/                   Screenshots and the submission kit
```

## 3D rendering
- **Coordinates.** Everything is in local metres: the origin is the Memorial Union area (38.5405, −121.753), with x pointing east and z pointing south. The Python builders project OpenStreetMap, the tree inventory and GTFS into this frame once.
- **Buildings.** All buildings are one merged mesh with one draw call. Heights come from OpenStreetMap where tagged, or are estimated from building type and footprint. A custom shader draws windows from world position, lights some of them at night, and highlights the selected building. Roof colours are sampled from public-domain NAIP aerial photos, which is why Hart Hall's red tile looks right.
- **Trees.** Trees are instanced by shape (broadleaf, conifer, small ornamental, palm), sized by recorded height and trunk, with winter colours on deciduous species.
- **People and buses.**
  - Walkers, bikes and scooters are instanced meshes moving along the path graph, each with a shirt colour per instance.
  - Buses are interpolated along their route lines between server updates, so they glide instead of jumping.
- **Sky and weather.**
  - The sky is a dome drawn at the far plane. It blends from the fog colour at the horizon, so the ground melts into it, up to a deeper blue, with a sun glow.
  - Clouds are drawn on a virtual cloud layer inside the same shader. Invisible puffs above campus cast the moving cloud shadows.
  - Rain is 9,000 streaks animated in a shader around the camera. Forecast words ("Rain", "Partly Sunny", "Fog"…) map to cloud cover, rain, fog distance and light level.
- **Light and post-processing.**
  - The sun's shadow follows the camera target and snaps to whole shadow-map pixels, so edges don't shimmer.
  - Effects run in this order: render, ambient occlusion (GTAO), a horizontal and vertical tilt-shift blur that is stronger when the camera is low and close, bloom (night only), then ACES tone mapping.
- **Labels.** Building names, pins and friend tags are HTML elements placed by `CSS2DRenderer`, faded by distance and hidden while a plan is open, so the route stands out.
- **Performance.** `?quality=low` turns off the costly effects for older laptops.

## Interface design
- **One visual language.** Every floating panel uses the same frosted glass, a hairline white edge and a soft layered shadow. Neutrals are cool so they sit with the sky, accents are UC Davis navy (`#022851`) and gold (`#ffbf00`), and type is Inter (bundled locally). The tokens are at the top of `src/style.css`.
- **Layout by task.**
  - **Top left:** what you're doing now (name and clock, the planner, building search, bus status).
  - **Right rail:** map controls, with the red SOS button always one tap away.
  - **Bottom dock:** campus life in three groups (find, plan, people), with Ask Aggie in gold.
  - **Drawer:** panels open in a right-hand drawer that becomes a bottom sheet on phones.
- **Honest labels.**
  - Scheduled buses are labelled as scheduled, and replays as replays.
  - Hours show their source and the date they were checked.
  - Club posts are marked as demos, and any data that's missing says so instead of guessing.
- **Accessible basics.** Real buttons and labels, `aria-live` regions for status messages, visible focus, and tap targets of at least 40 px on the dock and rail.

## Privacy, safety and abuse limits
- **Keys:**
  - Keys never reach the browser, and `.env` is git-ignored.
  - In production the key lives in a separate environment file outside the repo.
- **Per-visitor AI limits** (`server/guard.js`):
  - 10 per minute and 150 per day for each visitor, 3,000 per day for everyone.
  - Visitors are identified by Cloudflare's `CF-Connecting-IP` header.
  - Past the limit the map still works, and only the AI answers pause.
- **Friends:**
  - Location is shared only with people who have your room code, and only while your tab is open. Closing the tab leaves the room.
  - Rooms live in server memory and are never written to disk.
  - Input is cleaned on the server: id, name length, colour format, ride type and position range.
- **Public mode** (`PUBLIC_MODE=1`): a published club event is returned only to the person who posted it, so strangers can't post to everyone's map.
- **Stored on your device only:** interests, saved events, chat history and your classes stay in your browser's local storage.
- **Safety numbers:** the SOS numbers were checked against the official UC Davis urgent-assistance page on Dec 19, 2026.
- **Not affiliated with UC Davis.** This is a student project.

## Run it
Needs Node.js 20.19 or later (Python 3 only to rebuild data).

```bash
npm install
npm run dev
```

Open http://localhost:5173 (add `?quality=low` on slower laptops).

- **Connect Nexus:** run `nexus login` once (the server asks the Nexus CLI for the key), or copy `.env.example` to `.env` and set `FIREWORKS_API_KEY`.
- **Replay a class day:** http://localhost:5173/?at=2027-01-06T12:10. The app labels it as a replay.
- **Preview weather:** add `?wx=rain` (or `clear`, `cloudy`, `storm`, `fog`), or use the Layers menu.
- **Live buses:** set `SWIFTLY_API_KEY` in `.env` for Unitrans GTFS-realtime GPS. Without it, buses are placed from the published schedule and labelled "on schedule".

### Test it
```bash
npm test
```
14 tests, no key or network needed:
- **Planner:** plans add up, closed places are never offered, visits finish before closing, and bad AI output is rejected.
- **Friends:** typo'd codes are refused, live positions update, leaving works, and bad input is cleaned.
- **Public mode:** club posts stay private.
- **AI limits:** each visitor is capped per minute.

### Environment variables
| Variable | Default | Purpose |
|---|---|---|
| `FIREWORKS_API_KEY` | from `nexus key export` | Nexus key (server only) |
| `NEXUS_MODEL` | `auto` | Model name sent to Nexus |
| `SWIFTLY_API_KEY` | empty | Live Unitrans GPS |
| `PUBLIC_MODE` | empty | `1` keeps club posts on the poster's device |
| `PUBLIC_HOST` | empty | Domain(s) `vite preview` answers on, comma-separated |
| `AI_PER_MIN` / `AI_PER_DAY` / `AI_ALL_DAY` | 10 / 150 / 3000 | AI request limits |

## Host it
The API runs inside the Node server, so use any machine that runs Node, not a static host.

```bash
npm install && npm run build
FIREWORKS_API_KEY=... PUBLIC_MODE=1 PUBLIC_HOST=your.domain \
  npx vite preview --host 127.0.0.1 --port 8805
```

Put HTTPS in front of it, because browsers share location only on https pages. The live site runs as a user systemd service behind a Cloudflare Tunnel to `127.0.0.1:8805`. After changing code, run `npm run build` and restart the service.

## Data and how to refresh it
| File | Built by | From |
|---|---|---|
| `public/campus.json` | `scripts/build_campus.py` | OpenStreetMap (Overpass), UC Davis tree inventory (ArcGIS), USGS NAIP aerial imagery |
| `data/paths.json` | `scripts/build_paths.py` | OpenStreetMap streets and paths (walking and biking graph) |
| `public/unitrans.json`, `data/unitrans_schedule.json` | `scripts/build_unitrans.py` | Unitrans GTFS |
| `data/hours.json` | by hand | Opening hours checked Dec 19, 2026, each with its source |

The built files are in the repo. To rebuild from fresh sources:

```bash
npm run fetch   # OpenStreetMap, UC Davis tree inventory, USGS aerial imagery
npm run data    # rebuild campus.json, paths.json and the Unitrans files (downloads the schedule if missing)
```

Events and dining are fetched live by the server and cached (events for 30 minutes, dining for an hour). A copy of the last good feed and the Nexus event tags are kept in `data/` at runtime and are git-ignored.

## Limits
- **Estimated times:** travel, queue and eating times are estimates. Walking is 1.3 m/s, biking 4 m/s, and visit lengths are fixed in `server/planner.js`.
- **Hand-checked hours:** only nine campus places have them (Dec 19, 2026). Others use OpenStreetMap, which is often missing or out of date, or are marked "not confirmed".
- **What it can't check:** prices, diets, queues or class schedules, and it doesn't plan bus trips.
- **Map coverage:** building heights are estimates, trees off campus are approximate, and the map covers central campus and part of downtown Davis only.
- **Buses:** without a Swiftly key, bus positions are schedule estimates and won't show delays.
- **Events:** Aggie Life hides some locations until you sign in, so those events have no pin. Over winter break the feed is sparse.
- **Dining:** menus appear only when UC Davis Dining posts them. Cuarto is north of the mapped area, so it has no pin.
- **Restarts:** friend rooms and published club events are kept in memory and reset on restart. Open rooms re-form on the next update.
- **Live location:** it needs https and the browser's permission. Phones pause background tabs, so a friend who switches apps shows as "last seen".

## Credits and disclosures
- **Map data:** © OpenStreetMap contributors, available under the Open Database License (ODbL).
- **Campus trees:** UC Davis Grounds tree database (public ArcGIS layer).
- **Aerial imagery for roof colours:** USGS / USDA NAIP via The National Map (public domain).
- **Buses:** ASUCD Unitrans GTFS and GTFS-realtime (via Swiftly).
- **Weather:** the US National Weather Service API.
- **Events:** the public Aggie Life (CampusGroups) RSS feed.
- **Dining:** hours and menus from housing.ucdavis.edu.
- **Safety numbers:** https://www.ucdavis.edu/about/student-safety/urgent-assistance
- **Libraries:** three.js (MIT), Vite (MIT), opening_hours (LGPL-3.0), gtfs-realtime-bindings (Apache-2.0), Inter via @fontsource (OFL-1.1).
- **Visual inspiration:** QuestSC, a 3D map of USC by Sujay Maladi. No code or assets were reused.
- **AI assistance:** written with Claude Code connected to Fireworks Nexus, under the team's direction and review. The app uses Nexus Auto at runtime.
