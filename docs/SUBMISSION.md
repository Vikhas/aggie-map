# Submission kit (Fireworks Ultra-fast Buildathon)

Deadline: **Sun Dec 20, 2026, 8:59 PM PST** (Mon Dec 21, 04:59 UTC). Recheck https://ultra-fast-buildathon.fireworks.ai before submitting.

## Project description (169 of 180 characters)
> 3D UC Davis map that plans your gap between classes: events, free food, dining, Unitrans buses, friends and a campus guide. Nexus reads requests; code checks every time.

## Links
- Live app: https://aggiemap.vikhas.com
- Class-day replay (campus food is closed for winter break until Jan 4): https://aggiemap.vikhas.com/?at=2027-01-06T12:10
- Repo: _add the public GitHub URL_
- Setup, dependencies and model settings: README.md ("Run it", "Model settings", "Host it")

## How Nexus is used
Every AI call goes to `POST https://api.fireworks.ai/inference/v1/chat/completions` with `model: "auto"`.
Nexus only *reads and ranks*; ordinary code computes every route, time and opening hour and validates every id Nexus returns.

| Feature | What Nexus does | What code checks |
|---|---|---|
| Gap planner | Reads "45 min between Wellman and Kemper, hungry" into JSON | Routes on OSM paths, checks hours, timings, spare minutes |
| Event tags | Tags Aggie Life events (free food, cultural, career…) | Only known tags kept; free food also from the feed's own flag |
| For you | Picks events for your interests with a one-line reason | Only real event ids accepted |
| Plan my week | Reads pasted classes; picks an idea per gap | Gaps computed from times; ideas from a fixed list with real places |
| Ask Aggie | Chooses a tool, then answers only from the tool's result | Tools are code (buildings, Unitrans schedule, dining, events, safety); only links in the result may be cited |
| Club tools | Drafts an event from one sentence | Venues chosen by capacity in code; dates/times validated |

The panel and chat show the model that answered and the time it took (models seen: `deepseek-v4p1-flash-1214-ultrafast`, `glm-5p3-flash`; typical feature calls 1.3–5 s).

## Demo video plan (about 4 minutes, narrated by a person, no AI voice)
1. **Problem (0:00–0:30).** "Between classes at UC Davis you have 45 minutes, and hours, walking times, events and buses are all in different places." Show the 3D campus.
2. **Gap planner, live (0:30–1:20).** On the class-day replay link, type "45 min between Wellman and Kemper, hungry". Show the plan, route and model/time line. Change walk to bike and show it replans without AI.
3. **Ask Aggie (1:20–2:00).** "When is the next bus near the Silo?" then "Are the dining commons open?" (real winter-break closures). Point out it cites only real links and calls bus times "scheduled".
4. **Events, free food, For you, My week (2:00–2:50).** Free-food filter; pick interests and get picks with reasons; paste classes and swipe keep/skip on gap ideas.
5. **Friends and safety (2:50–3:30).** On two phones: start a room, open the invite link, share live location, walk and watch the avatar move. Tap SOS to show the official numbers.
6. **The map (3:30–3:50).** Tilt to show the sky; switch weather to rain; night mode; Unitrans buses moving.
7. **Close (3:50–4:10).** "My favorite feature about Fireworks Nexus is…" (say it in your own words).

Tip: record the friends part on the live https site (location sharing needs https).

## Checklist
- [ ] Public GitHub repo created and pushed (no `.env`, keys or `node_modules`)
- [ ] Demo video recorded, about 4 min (5 max), human narration
- [ ] Each builder: Nexus Account ID, usage note, social profiles
- [ ] Screenshots of Analytics > Usage and Savings for each builder (Account ID visible; hide emails, keys and billing)
- [ ] Both builders on the same track and model category, both marked ready
- [ ] Disclosures below pasted into the form

## Disclosures
- **AI assistance:** built with Claude Code (Anthropic), connected to Fireworks Nexus, writing most of the code under our direction and review. The app itself uses Nexus Auto at runtime.
- **Prior work:** none; the project was started during the event (Dec 2026).
- **Third-party code and data:** three.js (MIT), Vite (MIT), opening_hours (LGPL-3.0), gtfs-realtime-bindings (Apache-2.0), Inter font via @fontsource (OFL). Data: OpenStreetMap (ODbL), UC Davis Grounds tree inventory, USGS/USDA NAIP imagery (public domain), Unitrans GTFS, Aggie Life public RSS, UC Davis Dining pages, National Weather Service API. Visual style inspired by QuestSC (USC); no code or assets reused.
- **Not affiliated with UC Davis.**
