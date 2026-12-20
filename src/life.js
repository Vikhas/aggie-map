// Campus life panels and map layers: events and free food, dining commons, "for you", plan my week,
// the Aggie guide chat, friends with avatars, club event drafts, study/gym/water, and the SOS sheet.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { walkerGeos, bikeGeos, scooterGeos } from './traffic.js';

const TAGS = ['free food', 'social', 'career', 'cultural', 'sports', 'academic', 'arts', 'wellness', 'gaming', 'tech', 'volunteer', 'faith', 'music', 'outdoors'];
const COLORS = ['#022851', '#ffbf00', '#c8102e', '#2f7d6d', '#8a4fa3', '#d9822b', '#4a6fa5', '#f2f2f2'];
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`aggie:${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`aggie:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false).map((x) => (typeof x === 'string' || typeof x === 'number' ? document.createTextNode(String(x)) : x)));
  return el;
}
const ICON = {
  event: '<svg viewBox="0 0 24 24"><path d="M7 2h2v2h6V2h2v2h3v18H4V4h3zm-1 7v11h12V9z"/></svg>',
  food: '<svg viewBox="0 0 24 24"><path d="M7 2v8a2 2 0 0 0 2 2v10h2V12a2 2 0 0 0 2-2V2h-1.5v6h-1V2h-1.5v6h-1V2zm9 0c-1.7 0-3 2.2-3 5v6h2v9h2V2z"/></svg>',
  dining: '<svg viewBox="0 0 24 24"><path d="M3 11h18a9 9 0 0 1-18 0zm2-3h14v2H5zm6-5h2v4h-2z"/></svg>',
  water: '<svg viewBox="0 0 24 24"><path d="M12 2s7 7.6 7 12.5A7 7 0 0 1 5 14.5C5 9.6 12 2 12 2z"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zm16 0h-4a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h5z"/></svg>',
  gym: '<svg viewBox="0 0 24 24"><path d="M2 10h2V7h3v10H4v-3H2zm20 0h-2V7h-3v10h3v-3h2zM8 11h8v2H8z"/></svg>',
};

export function createLife({ scene, camera, params, flyTo, openCard, renderer }) {
  const at = params.get('at');
  const q = (p) => (at ? `${p}${p.includes('?') ? '&' : '?'}at=${encodeURIComponent(at)}` : p);
  const api = async (path, body) => {
    const res = await fetch(q(`/api/life/${path}`), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.error || `Error ${res.status}`);
    return json;
  };
  const group = new THREE.Group();
  scene.add(group);
  const drawer = document.getElementById('drawer');
  const dock = document.getElementById('dock');
  let open = null, openArg;
  let events = [];
  const pins = [];      // { obj, el, kind }
  const v3 = (x, z, y = 0) => new THREE.Vector3(x, y, z);

  // ---------------------------------------------------------------- map pins

  function pin(kind, x, z, y, html, title, onClick, extra = '') {
    const el = h('div', { class: `pin life ${kind} ${extra}`, title });
    el.innerHTML = html;
    el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    const obj = new CSS2DObject(el);
    obj.position.set(x, y, z);
    group.add(obj);
    const p = { obj, el, kind, show: true };
    pins.push(p);
    return p;
  }
  function clearPins(kind) {
    for (let i = pins.length - 1; i >= 0; i--) {
      if (pins[i].kind !== kind) continue;
      group.remove(pins[i].obj);
      pins[i].el.remove();
      pins.splice(i, 1);
    }
  }
  function showEvent(e) {
    openCard(e.food ? 'Free food · event' : `${e.source === 'Aggie Life' ? 'Aggie Life' : 'Club'} event`, e.title,
      `${e.when} · ${e.place?.name || e.location}`, [
        { name: e.group || 'Organizer', sub: e.desc ? e.desc.slice(0, 220) : (e.type || '') },
        e.link ? { name: 'Details and RSVP', sub: e.link } : null,
        e.club ? { name: 'Demo', sub: e.source } : null,
      ].filter(Boolean));
    if (e.place) flyTo(v3(e.place.x, e.place.z), 300);
  }
  function drawEventPins() {
    clearPins('event');
    const byPlace = new Map();
    for (const e of events) if (e.place) {
      const key = e.place.name;
      if (!byPlace.has(key)) byPlace.set(key, []);
      byPlace.get(key).push(e);
    }
    for (const list of byPlace.values()) {
      const e = list[0];
      const food = list.some((x) => x.food);
      pin('event', e.place.x, e.place.z, (e.place.h || 10) + 14, `${food ? ICON.food : ICON.event}<b>${list.length > 1 ? list.length : ''}</b>`,
        `${list.length} event${list.length > 1 ? 's' : ''} at ${e.place.name}`, () => { showEvent(list[0]); if (list.length > 1) openPanel('events', e.place.name); }, food ? 'food-pin' : '');
    }
  }
  async function loadEvents() {
    try {
      const fresh = (await api('events?days=30')).events;
      const mine = store.get('myClubEvents', []).filter((e) => new Date(e.end) > Date.now());
      events = [...fresh, ...mine].sort((a, b) => new Date(a.start) - new Date(b.start));
      drawEventPins();
      const n = events.filter((e) => e.food).length;
      dock.querySelector('[data-panel="events"] i').textContent = events.length || '';
      dock.querySelector('[data-panel="events"] i').hidden = !events.length;
      document.getElementById('dock-food-count').textContent = n ? String(n) : '';
      if (open === 'events') { const a = openArg; open = null; openPanel('events', a); }
    } catch (err) {
      console.warn('events unavailable', err);
    }
  }

  // ---------------------------------------------------------------- panels

  const panels = {
    events: (focus) => {
      let range = 7, foodOnly = focus === 'food', text = focus && focus !== 'food' ? focus : '';
      const list = h('div', { class: 'life-list' });
      const render = () => {
        const until = Date.now() + range * 86400_000;
        const items = events.filter((e) => new Date(e.start).getTime() <= until && (!foodOnly || e.food)
          && (!text || `${e.title} ${e.group} ${e.place?.name || ''} ${e.tags.join(' ')}`.toLowerCase().includes(text.toLowerCase())));
        list.replaceChildren(...(items.length ? items.map((e) => h('button', { class: 'life-item', onclick: () => showEvent(e) },
          h('div', { class: 'li-top' }, h('b', {}, e.title), e.live ? h('span', { class: 'chip live' }, 'Now') : null, e.food ? h('span', { class: 'chip food' }, 'Free food') : null),
          h('div', { class: 'li-sub' }, `${e.when} · ${e.place?.name || e.location}`),
          h('div', { class: 'li-sub muted' }, e.group),
          h('div', { class: 'chips' }, e.tags.filter((t) => t !== 'free food').slice(0, 4).map((t) => h('span', { class: 'chip' }, t))),
        )) : [h('p', { class: 'muted' }, foodOnly ? 'No free-food events listed in this window. Over winter break, clubs post very few events.' : 'Nothing listed for this window.')]));
      };
      const ranges = h('div', { class: 'seg' }, [[1, 'Today'], [7, 'This week'], [30, 'Next 30 days']].map(([d, label]) =>
        h('button', { class: d === range ? 'on' : '', onclick: (e) => { range = d; ranges.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); render(); } }, label)));
      const food = h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: foodOnly, onchange: (e) => { foodOnly = e.target.checked; render(); } }), ' Free food only');
      if (foodOnly) range = 30;
      const search = h('input', { class: 'life-input', placeholder: 'Search events, clubs, places', value: text, oninput: (e) => { text = e.target.value; render(); } });
      render();
      return [h('p', { class: 'muted small' }, `${events.length} upcoming events from the Aggie Life public feed. Tags and free-food labels are read by Fireworks Nexus.`), search, ranges, food, list];
    },

    dining: () => {
      const box = h('div', { class: 'life-list' }, h('p', { class: 'muted' }, 'Checking UC Davis Dining…'));
      api('dining').then(({ commons }) => {
        box.replaceChildren(...commons.map((c) => {
          const closed = c.closedNow;
          const menus = Object.entries(c.menu || {});
          return h('div', { class: 'life-item static' },
            h('div', { class: 'li-top' }, h('b', {}, c.name), h('span', { class: `chip ${closed ? 'closed' : 'open'}` }, closed ? 'Closed' : 'Regular hours')),
            closed ? h('div', { class: 'li-sub' }, `${closed.name}. ${closed.resume || ''}`) : null,
            c.hours ? h('div', { class: 'li-sub muted' }, c.hours.replace(/\s+:\s+/g, ': ')) : null,
            menus.length ? h('div', { class: 'li-sub' }, menus.map(([meal, zones]) => `${meal}: ${Object.values(zones).join(' · ')}`).join(' | ')) : h('div', { class: 'li-sub muted' }, closed ? 'No menu while closed.' : 'Menu not posted yet.'),
            c.error ? h('div', { class: 'li-sub muted' }, c.error) : null,
            h('div', { class: 'row' },
              c.place ? h('button', { class: 'link-btn', onclick: () => flyTo(v3(c.place.x, c.place.z), 280) }, 'Show on map') : h('span', { class: 'muted small' }, c.offMap || ''),
              h('a', { class: 'link-btn', href: c.url, target: '_blank', rel: 'noopener' }, 'Official page')));
        }), h('p', { class: 'muted small' }, 'Hours and closures read from housing.ucdavis.edu.'));
        clearPins('dining');
        for (const c of commons) if (c.place) pin('dining', c.place.x, c.place.z, 22, ICON.dining, `${c.name}: ${c.closedNow ? 'closed' : 'regular hours'}`, () => openPanel('dining'), c.closedNow ? 'closed' : '');
      }).catch((err) => box.replaceChildren(h('p', { class: 'muted' }, err.message)));
      return [box];
    },

    foryou: () => {
      const chosen = new Set(store.get('interests', []));
      const starred = new Set(store.get('starred', []));
      const out = h('div', { class: 'life-list' });
      const chips = h('div', { class: 'chips pick' }, TAGS.map((t) => h('button', {
        class: `chip ${chosen.has(t) ? 'on' : ''}`,
        onclick: (e) => { chosen.has(t) ? chosen.delete(t) : chosen.add(t); e.currentTarget.classList.toggle('on'); store.set('interests', [...chosen]); },
      }, t)));
      const note = h('input', { class: 'life-input', placeholder: 'Anything else? e.g. "first-year, into robotics"', value: store.get('about', '') });
      const go = h('button', { class: 'primary' }, 'Find events for me');
      go.addEventListener('click', async () => {
        store.set('about', note.value);
        go.disabled = true; go.textContent = 'Thinking…';
        try {
          const r = await api('foryou', { interests: [...chosen], note: note.value });
          out.replaceChildren(...(r.picks.length ? r.picks.map(({ event: e, why }) => h('div', { class: 'life-item' },
            h('div', { class: 'li-top' }, h('b', {}, e.title), h('button', {
              class: `star ${starred.has(e.id) ? 'on' : ''}`, title: 'Save',
              onclick: (ev) => { ev.stopPropagation(); starred.has(e.id) ? starred.delete(e.id) : starred.add(e.id); ev.currentTarget.classList.toggle('on'); store.set('starred', [...starred]); },
            }, '★')),
            h('div', { class: 'li-sub' }, `★ ${why}`),
            h('div', { class: 'li-sub muted' }, `${e.when} · ${e.place?.name || e.location}`),
            h('button', { class: 'link-btn', onclick: () => showEvent(e) }, 'Open'))) : [h('p', { class: 'muted' }, 'No matching events yet.')]),
          h('p', { class: 'muted small' }, r.by === 'nexus' ? `Ranked by Fireworks Nexus (${r.model}, ${r.ms} ms).` : 'Ranked by keyword match (AI unavailable).'));
        } catch (err) { out.replaceChildren(h('p', { class: 'muted' }, err.message)); }
        go.disabled = false; go.textContent = 'Find events for me';
      });
      return [h('p', { class: 'muted small' }, 'Pick what you like. Saved only in this browser.'), chips, note, go, out];
    },

    week: () => {
      const ta = h('textarea', { class: 'life-input', rows: 4, placeholder: 'ECS 36A MWF 10:00-10:50 Wellman Hall\nMAT 21A MWF 1:10-2:00 Giedt Hall\nCHE 2B TR 12:10-1:30 Young Hall' });
      ta.value = store.get('classes', '');
      const out = h('div', { class: 'life-list' });
      const go = h('button', { class: 'primary' }, 'Plan my week');
      go.addEventListener('click', async () => {
        store.set('classes', ta.value);
        go.disabled = true; go.textContent = 'Planning…';
        try {
          const r = await api('week', { classes: ta.value, interests: store.get('interests', []) });
          const kept = [];
          let i = 0;
          const deck = h('div', { class: 'deck' });
          const summary = h('div', { class: 'life-list' });
          const next = () => {
            if (i >= r.cards.length) {
              deck.replaceChildren(h('p', { class: 'muted' }, r.cards.length ? `Done. You kept ${kept.length} of ${r.cards.length}.` : 'No gaps of 30+ minutes between your classes.'));
              summary.replaceChildren(...kept.map((c) => h('button', { class: 'life-item', onclick: () => c.place && flyTo(v3(c.place.x, c.place.z), 280) },
                h('b', {}, `${c.day} ${c.from}–${c.to}`), h('div', { class: 'li-sub' }, c.idea))));
              return;
            }
            const c = r.cards[i];
            const card = h('div', { class: 'swipe' },
              h('div', { class: 'card-kicker' }, `${c.day} · ${c.from}–${c.to} · ${c.minutes} min`),
              h('b', {}, c.idea), h('div', { class: 'li-sub' }, c.why),
              h('div', { class: 'li-sub muted' }, `After ${c.after}, before ${c.before}`),
              h('div', { class: 'row' }, h('button', { class: 'skip', onclick: () => decide(false) }, 'Skip'), h('button', { class: 'keep', onclick: () => decide(true) }, 'Keep')));
            let sx = null;
            card.addEventListener('pointerdown', (e) => { sx = e.clientX; card.setPointerCapture(e.pointerId); });
            card.addEventListener('pointermove', (e) => { if (sx !== null) card.style.transform = `translateX(${e.clientX - sx}px) rotate(${(e.clientX - sx) / 20}deg)`; });
            card.addEventListener('pointerup', (e) => { const dx = e.clientX - (sx ?? e.clientX); sx = null; if (Math.abs(dx) > 80) decide(dx > 0); else card.style.transform = ''; });
            if (c.place) flyTo(v3(c.place.x, c.place.z), 420);
            function decide(keep) { if (keep) kept.push(c); card.classList.add(keep ? 'gone-right' : 'gone-left'); setTimeout(() => { i++; next(); }, 220); }
            deck.replaceChildren(card);
          };
          out.replaceChildren(h('p', { class: 'muted small' }, `Read ${r.classes.length} classes with Fireworks Nexus (${r.model}). Gaps are computed from your times; swipe right to keep, left to skip.`), deck, summary);
          next();
        } catch (err) { out.replaceChildren(h('p', { class: 'muted' }, err.message)); }
        go.disabled = false; go.textContent = 'Plan my week';
      });
      return [h('p', { class: 'muted small' }, 'Paste your classes, one per line. Stored only in this browser.'), ta, go, out];
    },

    guide: () => {
      const log = h('div', { class: 'chat' });
      const history = store.get('chat', []).slice(-10);
      const bubble = (m) => h('div', { class: `msg ${m.role}` }, m.content);
      log.append(...(history.length ? history.map(bubble) : [bubble({ role: 'assistant', content: "Hi, I'm Aggie! Ask me about buses, food, events, buildings, or what to do with a free hour. 🐮" })]));
      const input = h('input', { class: 'life-input', placeholder: 'Ask Aggie…', maxlength: 300 });
      const send = async (text) => {
        if (!text.trim()) return;
        history.push({ role: 'user', content: text });
        log.append(bubble({ role: 'user', content: text }));
        const wait = bubble({ role: 'assistant', content: '…' });
        log.append(wait);
        log.scrollTop = log.scrollHeight;
        input.value = '';
        try {
          const r = await api('guide', { messages: history });
          wait.textContent = r.reply;
          wait.title = `Fireworks Nexus · ${r.model} · ${r.ms} ms · tool: ${r.tool}`;
          history.push({ role: 'assistant', content: r.reply });
          store.set('chat', history.slice(-10));
          if (r.fly) flyTo(v3(r.fly.x, r.fly.z), 320);
        } catch (err) { wait.textContent = err.message; }
        log.scrollTop = log.scrollHeight;
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(input.value); });
      const ideas = h('div', { class: 'chips' }, ['Next bus near Wellman?', 'Any free food this week?', 'Are the dining commons open?', '40 min and hungry at the MU'].map((t) => h('button', { class: 'chip', onclick: () => send(t) }, t)));
      setTimeout(() => { log.scrollTop = log.scrollHeight; input.focus(); }, 50);
      return [log, ideas, h('div', { class: 'row' }, input, h('button', { class: 'primary', onclick: () => send(input.value) }, 'Send')),
        h('button', { class: 'link-btn', onclick: () => { store.set('chat', []); openPanel('guide'); } }, 'Clear chat')];
    },

    friends: () => friendsPanel(),

    club: () => {
      const ta = h('textarea', { class: 'life-input', rows: 3, placeholder: 'Board game night next Friday 6–9pm, about 40 people, free pizza' });
      const group = h('input', { class: 'life-input', placeholder: 'Club name', value: store.get('club', '') });
      const out = h('div', { class: 'life-list' });
      const go = h('button', { class: 'primary' }, 'Draft event');
      go.addEventListener('click', async () => {
        store.set('club', group.value);
        go.disabled = true; go.textContent = 'Drafting…';
        try {
          const r = await api('club/draft', { text: ta.value });
          const d = r.draft;
          const field = (k, label, type = 'text') => h('label', { class: 'club-field' }, label, h('input', { class: 'life-input', type, value: d[k] ?? '', oninput: (e) => { d[k] = type === 'number' ? +e.target.value : e.target.value; } }));
          let venue = r.venues[0]?.name;
          out.replaceChildren(
            h('p', { class: 'muted small' }, `Filled in by Fireworks Nexus (${r.model}). Check before publishing.`),
            field('title', 'Title'), h('div', { class: 'row' }, field('date', 'Date', 'date'), field('start', 'Start', 'time'), field('end', 'End', 'time')),
            field('expected', 'Expected people', 'number'),
            h('div', { class: 'li-sub' }, `${d.food ? 'Free food · ' : ''}${d.needs.join(', ')}`),
            h('b', {}, 'Suggested venues'),
            ...r.venues.map((v, i) => h('label', { class: 'life-item static' }, h('input', { type: 'radio', name: 'venue', checked: i === 0, onchange: () => { venue = v.name; if (v.place) flyTo(v3(v.place.x, v.place.z), 300); } }), ` ${v.room} · fits about ${v.fits}`)),
            h('p', { class: 'muted small' }, r.note),
            h('button', { class: 'primary', onclick: async (e) => {
              try {
                const p = await api('club/publish', { draft: d, venue, group: group.value });
                if (p.error) throw new Error(p.error);
                if (!p.shared) {
                  const when = new Date(p.event.start).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
                  store.set('myClubEvents', [...store.get('myClubEvents', []), { ...p.event, when, live: false }]);
                }
                e.target.textContent = p.shared ? 'Published on the map (demo)' : 'Published on your map (demo, only you see it)';
                e.target.disabled = true;
                await loadEvents();
                showEvent({ ...p.event, when: `${d.date} ${d.start}` });
              } catch (err) { e.target.textContent = err.message; }
            } }, 'Publish to campus map'));
          if (r.venues[0]?.place) flyTo(v3(r.venues[0].place.x, r.venues[0].place.z), 300);
        } catch (err) { out.replaceChildren(h('p', { class: 'muted' }, err.message)); }
        go.disabled = false; go.textContent = 'Draft event';
      });
      return [h('p', { class: 'muted small' }, 'Describe your event in plain English. Nexus fills in the details and we suggest a venue that fits.'), group, ta, go, out];
    },

    campus: () => {
      const box = h('div', { class: 'life-list' }, h('p', { class: 'muted' }, 'Loading…'));
      api('utilities').then((u) => {
        clearPins('util');
        for (const w of u.water) pin('util', w.x, w.z, 6, ICON.water, w.name, () => openCard('Water refill', w.name, 'From OpenStreetMap', []));
        if (u.gym.place) pin('util', u.gym.place.x, u.gym.place.z, 24, ICON.gym, u.gym.name, () => openPanel('campus'));
        if (u.study[0].place) pin('util', u.study[0].place.x, u.study[0].place.z, 30, ICON.book, 'Shields Library study rooms', () => openPanel('campus'));
        const item = (name, how, link, place) => h('div', { class: 'life-item static' }, h('b', {}, name), h('div', { class: 'li-sub' }, how),
          h('div', { class: 'row' }, place ? h('button', { class: 'link-btn', onclick: () => flyTo(v3(place.x, place.z), 300) }, 'Show on map') : null, link ? h('a', { class: 'link-btn', href: link, target: '_blank', rel: 'noopener' }, 'Open') : null));
        box.replaceChildren(
          ...u.study.map((s) => item(s.name, s.how, s.link, s.place)),
          item(u.gym.name, u.gym.how, u.gym.link, u.gym.place),
          item(`Water refill stations (${u.water.length} mapped)`, 'Only stations mapped in OpenStreetMap are shown; there are more on campus.', null, u.water[0]),
          h('p', { class: 'muted small' }, 'Live study-room and gym crowd data aren’t published openly, so these link to the official pages instead of guessing.'));
      }).catch((err) => box.replaceChildren(h('p', { class: 'muted' }, err.message)));
      return [box];
    },
  };
  const TITLES = { events: 'Events', dining: 'Dining Commons', foryou: 'For you', week: 'Plan my week', guide: 'Ask Aggie', friends: 'Friends', club: 'Club tools', campus: 'Study, gym & water' };

  function openPanel(name, arg) {
    if (open === name && arg === undefined) { closePanel(); return; }
    open = name;
    openArg = arg;
    dock.querySelectorAll('button[data-panel]').forEach((b) => b.classList.toggle('on', b.dataset.panel === name && ((b.dataset.arg === 'food') === (arg === 'food'))));
    drawer.replaceChildren(
      h('div', { class: 'drawer-head' }, h('b', {}, TITLES[name]), h('button', { class: 'card-close', 'aria-label': 'Close', onclick: closePanel }, '×')),
      h('div', { class: 'drawer-body' }, ...panels[name](arg)));
    drawer.hidden = false;
  }
  function closePanel() {
    open = null;
    drawer.hidden = true;
    dock.querySelectorAll('button[data-panel]').forEach((b) => b.classList.remove('on'));
  }
  dock.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-panel]');
    if (b) openPanel(b.dataset.panel, b.dataset.arg);
  });

  // ---------------------------------------------------------------- SOS

  const sos = document.getElementById('sos');
  document.getElementById('btn-sos').addEventListener('click', () => { sos.hidden = false; });
  sos.addEventListener('click', (e) => { if (e.target === sos || e.target.closest('.sos-close')) sos.hidden = true; });

  // ---------------------------------------------------------------- friends & avatars
  // The profile (name, colour, ride, cap) is shared by all tabs; the person (id), room and position belong to
  // one tab, so two tabs are two people and a reload keeps you in your room.

  const tab = {
    get(k, d) { try { return JSON.parse(sessionStorage.getItem(`aggie:${k}`)) ?? d; } catch { return d; } },
    set(k, v) { try { sessionStorage.setItem(`aggie:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const me = store.get('me', { name: '', color: '#022851', ride: 'walk', hat: true });
  delete me.id;
  store.set('me', me);
  let myId = tab.get('id', null);
  if (!myId) { myId = Math.random().toString(36).slice(2, 12); tab.set('id', myId); }
  let roomCode = tab.get('room', null);
  let myPos = tab.get('pos', null);     // [x, z] on the map, or null
  let live = tab.get('live', false);    // following the device's location
  let watchId = null, accuracy = null, firstFix = true;
  let members = [];
  let friendStatus = '';
  let picking = false;
  let lastSync = 0, syncing = false;
  const invite = params.get('room') ? params.get('room').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : null;

  const avatars = new Map();            // id -> { mesh, label, el, target, sig }
  const geos = { walk: walkerGeos(), bike: bikeGeos(), scooter: scooterGeos() };
  const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const hatGeo = new THREE.CylinderGeometry(0.2, 0.22, 0.12, 10).translate(0, 1.82, 0).scale(2.3, 2.3, 2.3);
  const ringGeo = new THREE.RingGeometry(2.4, 3.2, 24).rotateX(-Math.PI / 2);

  function avatarMesh(m, mine) {
    const g = new THREE.Group();
    const parts = geos[m.ride] || geos.walk;
    const shirtMat = new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.7, emissive: m.color, emissiveIntensity: 0.15 });
    g.add(new THREE.Mesh(parts.base, baseMat), new THREE.Mesh(parts.shirt, shirtMat));
    if (m.hat) g.add(new THREE.Mesh(hatGeo, new THREE.MeshStandardMaterial({ color: '#ffbf00', roughness: 0.6 })));
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: mine ? '#ffbf00' : m.color, transparent: true, opacity: 0.85, depthWrite: false }));
    ring.position.y = 0.25;
    g.add(ring);
    g.scale.setScalar(1.6); // friends stand out from the crowd
    g.traverse((o) => { o.castShadow = true; });
    const el = h('div', { class: `friend-tag ${mine ? 'me' : ''}` }, h('i', { style: `background:${m.color}` }), h('span', {}, mine ? 'You' : m.name));
    el.addEventListener('click', (e) => { e.stopPropagation(); openPanel('friends'); });
    const label = new CSS2DObject(el);
    label.position.set(0, 7.5, 0);
    g.add(label);
    return { mesh: g, label, el };
  }
  function upsertAvatar(m, mine = false) {
    if (m.x === null || m.x === undefined) { dropAvatar(m.id); return; }
    let a = avatars.get(m.id);
    const sig = `${m.ride}|${m.color}|${m.hat}|${mine ? 'me' : m.name}`;
    if (a && a.sig !== sig) { dropAvatar(m.id); a = null; }
    if (!a) {
      a = { ...avatarMesh(m, mine), sig, target: v3(m.x, m.z) };
      a.mesh.position.copy(a.target);
      group.add(a.mesh);
      avatars.set(m.id, a);
    }
    a.target.set(m.x, 0, m.z);
    a.el.classList.toggle('stale', !mine && m.ago > 60);
    a.el.classList.toggle('live', !!m.live);
  }
  function dropAvatar(id) {
    const a = avatars.get(id);
    if (!a) return;
    group.remove(a.mesh); a.el.remove(); avatars.delete(id);
  }
  function dropAvatarsExcept(ids) { for (const id of [...avatars.keys()]) if (!ids.has(id)) dropAvatar(id); }
  const mineAsMember = () => ({ id: myId, ...me, name: me.name || 'You', x: myPos?.[0] ?? null, z: myPos?.[1] ?? null, live, ago: 0 });

  function ago(sec) {
    if (sec < 15) return 'just now';
    if (sec < 90) return `${sec}s ago`;
    return `${Math.round(sec / 60)} min ago`;
  }
  function renderFriendList() {
    const list = document.getElementById('friend-list');
    const others = members.filter((m) => m.id !== myId);
    const badge = dock.querySelector('[data-panel="friends"] i');
    if (badge) badge.textContent = others.length ? String(others.length) : '';
    if (!list) return;
    if (!others.length) { list.replaceChildren(h('p', { class: 'muted small' }, 'No one else has joined yet. Send your invite link.')); return; }
    list.replaceChildren(...others.map((m) => h('button', { class: 'life-item', onclick: () => (m.x !== null ? flyTo(v3(m.x, m.z), 220) : null) },
      h('div', { class: 'li-top' }, h('i', { class: 'dot', style: `background:${m.color}` }), h('b', {}, m.name),
        h('span', { class: `chip ${m.live ? 'live-chip' : ''}` }, m.x === null ? 'no location yet' : m.live ? 'live location' : 'placed on map'), h('span', { class: 'chip' }, m.ride)),
      h('div', { class: 'li-sub muted' }, m.ago < 15 ? 'online now' : `last seen ${ago(m.ago)}`))));
  }
  function setStatus(text) {
    friendStatus = text;
    const el = document.getElementById('friend-status');
    if (el) el.textContent = text;
  }

  async function syncRoom({ join = false } = {}) {
    if (!roomCode || syncing) return;
    syncing = true;
    try {
      const r = await api('room', { code: roomCode, join, id: myId, name: me.name || 'Aggie', color: me.color, ride: me.ride, hat: me.hat, x: myPos?.[0] ?? null, z: myPos?.[1] ?? null, live });
      lastSync = Date.now();
      members = r.members;
      const ids = new Set([myId]);
      for (const m of members) { ids.add(m.id); if (m.id !== myId) upsertAvatar(m, false); }
      if (myPos) upsertAvatar(mineAsMember(), true); else dropAvatar(myId);   // your own avatar always comes from this tab
      dropAvatarsExcept(ids);
      renderFriendList();
      return true;
    } catch (err) {
      if (join) throw err;
      console.warn('room sync failed', err);
      return false;
    } finally { syncing = false; }
  }
  setInterval(() => syncRoom(), 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncRoom(); });
  window.addEventListener('pagehide', () => {
    if (!roomCode) return;
    // Closing the tab leaves the room right away instead of waiting for the timeout.
    navigator.sendBeacon?.('/api/life/room', new Blob([JSON.stringify({ code: roomCode, id: myId, leave: true })], { type: 'application/json' }));
  });

  function setMyPos(x, z) {
    myPos = [Math.round(x), Math.round(z)];
    tab.set('pos', myPos);
    upsertAvatar(mineAsMember(), true);
    if (Date.now() - lastSync > 1000) syncRoom();
  }
  if (myPos) upsertAvatar(mineAsMember(), true);

  // ---- live location (watchPosition), only in secure contexts (https or localhost)
  const toMap = (c) => [(c.longitude + 121.753) * 111320 * Math.cos((38.5405 * Math.PI) / 180), -(c.latitude - 38.5405) * 111132];
  function startLive() {
    if (!window.isSecureContext) {
      setStatus(`Browsers only share location on secure (https) pages. Open https://aggiemap.vikhas.com${roomCode ? `/?room=${roomCode}` : ''}, or pick your spot on the map.`);
      return false;
    }
    if (!navigator.geolocation) { setStatus('This browser can’t share location. Pick your spot on the map instead.'); return false; }
    stopLive(false);
    live = true; firstFix = true; tab.set('live', true);
    setStatus('Finding you…');
    watchId = navigator.geolocation.watchPosition(onFix, onFixError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    return true;
  }
  function stopLive(say = true) {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    if (live && say) setStatus('Stopped following your location. Your avatar stays where it was.');
    live = false; tab.set('live', false);
  }
  function onFix(p) {
    const [x, z] = toMap(p.coords);
    accuracy = Math.round(p.coords.accuracy || 0);
    if (x < -1700 || x > 1500 || z < -1000 || z > 1600) {
      stopLive(false);
      setStatus('You look off campus right now, so your location isn’t shown. Pick a spot on the map instead.');
      if (open === 'friends') openPanel('friends', 'refresh');
      return;
    }
    setMyPos(x, z);
    if (firstFix) { firstFix = false; flyTo(v3(x, z), 260); if (open === 'friends') openPanel('friends', 'refresh'); }
    setStatus(`Following your location${accuracy ? ` (about ±${accuracy} m)` : ''}. It updates as you move while this tab is open.`);
  }
  function onFixError(e) {
    if (e.code === 1) { stopLive(false); setStatus('Location is blocked for this site. Allow it in your browser’s site settings, or pick your spot on the map.'); if (open === 'friends') openPanel('friends', 'refresh'); }
    else if (e.code === 3) setStatus('Still looking for a location fix… (this can take a while indoors)');
    else setStatus('Couldn’t get a location fix. Try again outside, or pick your spot on the map.');
  }
  if (live) startLive();   // resume after a reload; permission is already granted so no prompt appears

  // Click on the map to place yourself while picking.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  renderer.domElement.addEventListener('click', (e) => {
    if (!picking) return;
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectPlane(ground, hit)) {
      picking = false;
      document.body.classList.remove('picking');
      stopLive(false);
      setMyPos(hit.x, hit.z);
      setStatus('Placed on the map. Friends in your room can see this spot.');
      openPanel('friends', 'refresh');
    }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picking) { picking = false; document.body.classList.remove('picking'); openPanel('friends', 'refresh'); } });

  async function enterRoom(code, join) {
    try {
      if (!code) {   // create a new room; the server picks the code
        const r = await api('room', { id: myId, name: me.name || 'Aggie', color: me.color, ride: me.ride, hat: me.hat, x: myPos?.[0] ?? null, z: myPos?.[1] ?? null, live });
        code = r.code;
      }
      roomCode = code;
      await syncRoom({ join: true });
      tab.set('room', roomCode);
      setStatus(join ? `Joined room ${roomCode}.` : `Room ${roomCode} is open. Send the invite link to your friends.`);
      if (!myPos && !live) setStatus(`${join ? `Joined room ${roomCode}` : `Room ${roomCode} is open`}. Now share your location or pick your spot so friends can find you.`);
    } catch (err) {
      roomCode = null;
      setStatus(err.message);
    }
    openPanel('friends', 'refresh');
  }
  async function leaveRoom() {
    const code = roomCode;
    roomCode = null; tab.set('room', null); members = [];
    stopLive(false);
    dropAvatarsExcept(new Set([myId]));
    renderFriendList();
    await api('room', { code, id: myId, leave: true }).catch(() => {});
    setStatus('You left the room. No one can see you now.');
    openPanel('friends', 'refresh');
  }
  const inviteLink = () => `${location.origin}${location.pathname}?room=${roomCode}`;
  async function shareInvite(btn) {
    const url = inviteLink();
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Find me on Aggie Map', text: `Join my Aggie Map room ${roomCode}`, url });
      else { await navigator.clipboard.writeText(url); btn.textContent = 'Link copied'; setTimeout(() => { btn.textContent = 'Copy invite link'; }, 1800); }
    } catch { setStatus(`Invite link: ${url}`); }
  }
  function showEveryone() {
    const pts = members.filter((m) => m.x !== null).map((m) => v3(m.x, m.z));
    if (myPos) pts.push(v3(myPos[0], myPos[1]));
    if (!pts.length) return;
    const box = new THREE.Box3().setFromPoints(pts);
    const c = box.getCenter(new THREE.Vector3());
    flyTo(c, Math.max(260, box.getSize(new THREE.Vector3()).length() * 1.6));
  }

  function friendsPanel() {
    const name = h('input', { class: 'life-input', placeholder: 'Your name (friends see this)', value: me.name, maxlength: 20, oninput: (e) => { me.name = e.target.value; }, onchange: save });
    const swatches = h('div', { class: 'swatches' }, COLORS.map((c) => h('button', { class: `sw ${me.color === c ? 'on' : ''}`, style: `background:${c}`, 'aria-label': `Colour ${c}`, onclick: (e) => { me.color = c; swatches.querySelectorAll('.sw').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on'); save(); } })));
    const rides = h('div', { class: 'seg' }, [['walk', 'Walk'], ['bike', 'Bike'], ['scooter', 'Scooter']].map(([r, label]) => h('button', { class: me.ride === r ? 'on' : '', onclick: (e) => { me.ride = r; rides.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); save(); } }, label)));
    const hat = h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: me.hat, onchange: (e) => { me.hat = e.target.checked; save(); } }), ' Aggie gold cap');
    function save() { store.set('me', me); if (myPos) upsertAvatar(mineAsMember(), true); syncRoom(); }

    const where = h('div', { class: 'row' },
      live
        ? h('button', { class: 'pill-btn on', onclick: () => { stopLive(); openPanel('friends', 'refresh'); } }, '● Following my location · Stop')
        : h('button', { class: 'pill-btn', onclick: () => { startLive(); } }, 'Share my live location'),
      h('button', { class: 'link-btn', onclick: () => { picking = true; document.body.classList.add('picking'); closePanel(); } }, 'Pick a spot on the map'));
    const status = h('p', { class: 'muted small', id: 'friend-status', 'aria-live': 'polite' },
      friendStatus || (live ? 'Following your location.' : myPos ? 'Your avatar is placed on the map.' : 'Share your location or pick a spot so friends can find you.'));

    let roomPart;
    if (roomCode) {
      const copy = h('button', { class: 'primary', onclick: (e) => shareInvite(e.currentTarget) }, 'Copy invite link');
      roomPart = h('div', { class: 'friends-room' },
        h('div', { class: 'row room-head' }, h('span', {}, 'Room'), h('b', { class: 'code' }, roomCode), h('span', { class: 'muted small' }, `${members.filter((m) => m.id !== myId).length} friend${members.filter((m) => m.id !== myId).length === 1 ? '' : 's'} here`)),
        h('div', { class: 'row' }, copy, h('button', { class: 'link-btn', onclick: showEveryone }, 'Show everyone'), h('button', { class: 'link-btn danger', onclick: leaveRoom }, 'Leave room')),
        h('div', { id: 'friend-list', class: 'life-list' }));
    } else {
      const code = h('input', { class: 'life-input code-input', placeholder: 'Code', maxlength: 6, value: invite || '', autocapitalize: 'characters', oninput: (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); } });
      code.addEventListener('keydown', (e) => { if (e.key === 'Enter' && code.value.length >= 5) enterRoom(code.value, true); });
      roomPart = h('div', { class: 'friends-room' },
        h('button', { class: 'primary', onclick: () => enterRoom(null, false) }, 'Start sharing with friends'),
        h('div', { class: 'row join-row' }, h('span', { class: 'muted small' }, 'or join a friend:'), code,
          h('button', { class: 'link-btn', onclick: () => { if (code.value.length < 5) { setStatus('Codes are 5 letters and numbers.'); return; } enterRoom(code.value, true); } }, 'Join')));
    }
    setTimeout(() => { renderFriendList(); syncRoom(); }, 30);
    return [
      roomPart,
      h('b', {}, 'Where you are'), where, status,
      h('details', { class: 'avatar-box', open: !me.name },
        h('summary', {}, h('b', {}, 'Your avatar'), h('span', { class: 'muted small' }, me.name ? ` · ${me.name}` : ' · add your name')),
        name, swatches, rides, hat),
      h('p', { class: 'muted small' }, 'Only people with your room code can see you, and only while this tab is open. Rooms are kept in memory and nothing is saved after you leave.'),
    ];
  }
  // Opened from an invite link (?room=CODE): show the join form with the code filled in.
  if (invite && !roomCode) setTimeout(() => { setStatus(`You were invited to room ${invite}. Tap Join, then share your location.`); openPanel('friends', 'invite'); }, 600);
  else if (roomCode) syncRoom();

  // ---------------------------------------------------------------- per frame

  let frame = 0;
  function update(dt) {
    for (const a of avatars.values()) {
      const d = a.target.clone().sub(a.mesh.position);
      d.y = 0;
      if (d.lengthSq() > 0.01) {
        a.mesh.position.addScaledVector(d, Math.min(1, dt * 2));
        a.mesh.rotation.y = Math.atan2(d.x, d.z);
      }
    }
    if (++frame % 10) return;
    for (const p of pins) {
      const far = camera.position.distanceTo(p.obj.position);
      const show = p.kind === 'util' ? far < 900 : far < 2600;
      if (show !== p.show) { p.el.classList.toggle('hidden-label', !show); p.show = show; }
    }
  }

  const ready = loadEvents();
  setInterval(loadEvents, 10 * 60_000);
  return { update, openPanel, closePanel, ready, get events() { return events; } };
}
