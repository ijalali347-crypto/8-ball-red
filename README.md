# 🎱 8 Ball Red — Pool with Friends

A friendly 8-ball pool game that runs in the phone browser — no build step, and installable like an app (see below).
v17: pocket cuts like the reference close-up — cushion band cut with straight angled (mitered) faces forming a trapezoid notch, jaw tips on the felt line, dark hole recessed in the rail behind the cushion line (no ring/blob on the felt); physics jaw points are the drawn tips. v16: aligned table geometry — felt ends at the cushion nose line the physics rebounds on (ball edge touches the visible cushion before bouncing; before, felt was drawn 24 units past the wall so balls bounced early), pockets centred in the rail wall with mouths flush at the cushion line. v15: one Menu button in game (Exit Game with double confirmation, then Mute/Unmute Sound — no sound/pause icons on screen) and hand-drag cue-ball placement (small hand over the white ball, drag and release to confirm, no Place button). v14: pockets that take balls — wide rail-notch mouths with real cushion gaps, jaw points, generous capture (28 corner / 27 side) checked before cushion reflection, and a mouth funnel so jaw hits rattle in; centre-aimed pots 108/108 in simulation (was 40/108). v13: accurate proportional cue power — pull distance, the % shown and the cue-ball speed are one linear scale (20% pull = 20% shown = 20% of max speed; max raised to 1860 units/s for a strong break), replacing the old curve that made low and full pulls feel alike. v12: pockets inset into the rails (corner holes in the rail corners, side notches in the long rails) with balls visibly dropping in; ball numbers fixed — exactly one number spot, clipped to the ball, never doubled/mirrored or sticking out, and the stripe is one smooth filled band.

Plain HTML/CSS/JavaScript (`index.html`, `styles-v17.css`, `game-v17.js`), made to be hosted free on **GitHub Pages**.

**Original design note:** 8 Ball Red has its own name, red/black/gold identity, logo, table,
and layout, drawn entirely in CSS/canvas code. It is not affiliated with, and does not copy
artwork, branding, or assets from, any commercial pool game. No coins, no real money —
just bragging rights.

## Play it

Once GitHub Pages is enabled for this repo (Settings → Pages → deploy from `main`, root folder),
open the Pages link on any phone and share that link with friends.

To run locally:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Modes (home menu)

- **🤖 Vs Computer** (default) — a simple AI that aims at a legal ball and pocket, with
  human-like error. Pick **Easy / Normal / Hard** on the menu: difficulty changes the
  computer's aim error, how thin a cut it will attempt, and power accuracy.
- **🌐 Online vs Friend** — room-code play on separate phones (beta, see below).
- **👥 Pass & Play** — 2 players on the same phone. Player 1 breaks.
- **⚡ Auto Match — coming soon.** Automatic matching is *not* faked: it needs the online
  backend (roadmap below). The menu button is disabled until that exists.

Enter names on the home menu, pick a mode, table, and cue, tap **PLAY**. The menu shows
your lifetime wins/games (saved only in your own browser). In game, the scoreboard tracks
games won; **⏸ pause** has Resume, Rematch (keeps the score), New game (resets it), the
cue rack, rules, and 🏠 Menu.

## City tables 🏙️

Pick your table on the home menu — **all unlocked**, choice saved on your phone, and in
online play the host's table is sent to the guest so both phones see the same table.
Every table is an original design with its own felt, rails, accent, and centre emblem:

| Table | Look |
|---|---|
| Crimson Classic | Deep emerald-teal felt, dark walnut rails, gold (default) |
| Dubai Marina | Deep teal felt, gold accents |
| Abu Dhabi Corniche | Navy felt, sand accents |
| Sharjah Heritage | Maroon felt, cream accents |
| Al Ain Oasis | Emerald felt, bronze accents |
| Fujairah Coast | Ocean-blue felt, coral accents |
| Ras Al Khaimah Peaks | Slate felt, amber accents |

## Opens in landscape, bigger table 📱

8 Ball Red **opens rotated (landscape)**, like a real pool table — not flat/upright.
The installed app declares landscape orientation, and tapping **PLAY** (or your first
tap, or Rematch) asks the browser for **full screen + landscape lock**. Browsers only
allow that from a tap, so if you open it upright you'll see a friendly **"Rotate your
phone"** prompt: tap it and the game rotates for you. If your browser blocks rotation
(notably iOS Safari), just turn the phone sideways yourself — or tap **Continue
upright** and play portrait as a fallback; you're never locked out. There is no page
scrolling during play, and the menu is laid out compactly for landscape too.

The landscape screen is divided into **4 sections** (v17), all in 8 Ball Red's own
red/gold/charcoal design:

- **Landscape (sideways, the default):** (1) a **top player bar** — menu button,
  each player's name plate with star badge, 7 ball slots, avatar tile with turn
  highlight, and a centre games-score tile; (2) the **table in its own framed
  centre section** (inside a centred box about 78% of the width (x 11.5%–89.5%, y 14.5%–99%), deep emerald-teal felt by default);
  (3) the **shooting cue stick in its own left section** (pull down, release to
  shoot); (4) a **right column** with the spin (cue-ball) button, 🎱 cue-rack
  button, a vertical **fine-aim ruler** (drag up/down), and a narrow
  pocketed-balls channel beside it. The table is centred with clear dark
  margins on all sides (top bar, cue track and right column sit in the
  margins, never over the pockets). Tap **Spin** and drag the red dot on the
  disc (top = follow, bottom = draw, sides = english; **Centre** resets).
  Balls use smoother, softer shading with a single soft contact shadow so
  they read less fake. **Both online phones need v17** for the new
  layout/controls.
- **Portrait (upright fallback):** the table stands **vertical**, filling the screen height —
  rack at the top, cue ball at the bottom. Both player cards and their **ball trays**
  (solids 1–7 on one card, stripes 9–15 on the other; pocketed balls dimmed, an
  8-ball badge when a player is on the 8) run down the **right side**, beside the
  separate **shooting cue stick** on the **far-right edge**: **pull it down and
  release to shoot** (the stick slides down its track, power fills green → yellow →
  red with a % readout, and the table cue pulls back with power). A horizontal
  **fine-aim ruler** sits along the **bottom** between the spin ball and the 🎱 Cue
  button, and pocketed balls collect in a channel above it. There is **no shoot
  button** and no power bar across the top.
- Rotating mid-game just re-renders the same game in the other layout — physics,
  scores, and turn are untouched.
- **Wrong-ball warning:** while aiming, if your first contact would be a foul
  (opponent's group first, the 8-ball too early, or the 8 first on an open table),
  the guide line turns red, a ⛔ marker appears on that ball, and a "Wrong ball"
  label shows. It warns only — shooting anyway still fouls. When groups are assigned,
  a big **"You are Solids!" / "You are Stripes!"** announcement plays.
- Some browsers block full-screen/rotation (notably **iOS Safari**). The game still
  works either way — rotate manually for the big landscape table, or play upright;
  installing it as an app (below) gives the cleanest landscape full-screen experience.
  Leaving to the menu exits full-screen and unlocks rotation.

## Real rolling balls & screen quality 🎱✨

Balls are rendered as **real rolling spheres**, not sliding pictures. Every ball has a
3D orientation that rolls without slipping as it travels (rotation axis across the
direction of travel, speed matched to distance), so **number spots and stripe bands
turn around the ball**, shrink and disappear around the far side, and come back —
exactly like watching a real ball. The cue ball has red dots so its roll and english
are visible: follow spins it forward, draw spins it backwards, side english spins it
about the vertical axis. The light, highlight, and shadow stay fixed while the surface
rolls underneath. **The turn waits until every ball has finished travelling *and*
finished spinning** — if the cue ball stops moving but is still spinning in place, you
watch it spin down before anyone can aim again.

The table is drawn at up to **3× device pixels** for a crisp, standard look (felt cloth
texture, wood grain, deep pockets, soft ball shadows), with **adaptive resolution**:
if a phone can't keep frames smooth, rendering steps down a tier automatically
(3× → 2× → 1.5× → 1×) so play never stutters.

## Cues 🎱

Pick your cue on the home menu, with the 🎱 **Cue** button in game, or in pause — **all unlocked**, choice saved on your
phone, and in online play each player sees the other's cue on their turn. Every design
is original and drawn in code: **Crimson Classic, Dubai Gold, Marina Teal, Desert Sand,
Midnight Carbon, Royal Emerald, Pearl White** (different shaft, wrap, pattern, ring, and
tip colours). Cues are **cosmetic only** — aiming guide, power, and physics are identical
for every cue, so play stays fair.

## Install it like an app 📲

8 Ball Red is a **PWA** (installable web app): open the Pages link, then either tap
**Install 8 Ball Red app** if the button appears, or use the browser menu →
**Add to Home Screen**. It then opens full-screen from its own icon and works offline
for local modes (online still needs internet). The installed app **opens in landscape** (the big-table view); upright portrait play remains as a fallback. Updates arrive automatically when a new version is published —
assets are versioned (`?v=10`) so phones don't mix old and new files.

A Play Store / App Store listing is a later step: it needs a developer account
(and store review), then wrapping this same web game. The PWA is the free first step.

## Controls

- **Drag on the table** to aim (touch or mouse). The dashed line shows the cue-ball path,
  the ghost circle shows first contact, and the gold line shows where that ball should go.
- **Fine aim:** in portrait, drag the **aiming ruler** along the bottom left/right;
  in landscape, drag **up/down the vertical ruler** in the right column. Both make
  only small, precise angle changes; ←/→ arrow keys also fine-aim. Disabled while
  balls move and on the computer's / friend's turn.
- **Pull the cue stick down, then release to shoot** (no shoot button):
  the separate shooting cue stands in the **left section in landscape** (right edge
  in portrait), wearing your selected cue design. **Drag it down** — the stick slides
  down its track, the table cue pulls back, and power fills **exactly in
  proportion** — the % shown is the power applied (20% = gentle, 50% = firm,
  100% = full break) — then **release to strike** at that %. Push it back up to near-zero and release to
  **cancel**. Dragging the table cue stick backwards also works as a secondary
  gesture. The shooting cue locks (dims) while balls roll/spin, on the computer's turn
  (you'll see it pull and release for the computer's shot), on your online friend's
  turn, and during ball-in-hand placement. A first-time hint shows until your first
  pull shot. Keyboard fallback (accessibility only, no on-screen button): focus the
  shooting cue, ↓/↑ arrows pull it, Enter/Space releases. You can't shoot while balls
  are rolling or still spinning.
  Aiming at a wrong-group ball shows a red ⛔ warning (see above).
- **Spin:** tap the cue-ball **Spin** button in the right column (landscape) to open the spin ball, then drag the red dot to add english —
  top = follow through after contact, bottom = draw back, left/right = side spin that
  kicks off cushions. **Centre** resets it. (Simplified spin, but it changes real shots,
  and the cue ball's red dots show the spin on the ball itself.)
- **Ball in hand** after a foul (and for the break): drag the cue ball to a free spot —
  behind the line on the break — then tap **Place ball here**.
- 🔊/🔇 (menu and in-game) toggles click/pocket sounds (generated in the browser, no audio files).
- **⏸ pause** (left edge in landscape, top-right in portrait) opens the cue rack, Rematch/New game/Menu, and rules without leaving the table.
- The gold bar under the active player's card is a gentle 30-second turn timer —
  visual only, no penalty when it fills.

## Rules (simplified, friendly)

- The table is **open** after the break. The first ball legally pocketed *after* the break
  assigns solids (1–7) and stripes (9–15). Balls pocketed on the break don't assign groups.
- Pocket your own ball legally and you shoot again. Pocketing only your opponent's ball
  ends your turn (their ball stays down).
- **Scratch system:** pocketing the cue ball is a **scratch** — a big SCRATCH banner
  shows, that player's scratch counter in the scoreboard goes up, the turn passes, and
  the opponent gets **ball in hand anywhere**: drag the cue ball to a free spot and tap
  **Place ball here**. Scratching while pocketing the 8-ball loses the game.
- **Other fouls:** hitting no ball, or hitting the wrong group first (including the
  8-ball first on an open table). Same ball-in-hand penalty.
- Clear your group, then pocket the 8-ball to win. Pocketing the 8 early, or scratching
  while pocketing it, loses. An 8-ball on the break is re-spotted.
- No "rail after contact" or called-pocket rules in this version.

**Full-screen troubleshooting:** if PLAY doesn't go full-screen, your browser is
blocking it (common on iOS Safari and inside some in-app browsers). Open the link in
Chrome/Samsung Internet, or install the app to the home screen for chrome-free play
sideways for the big landscape table. The game itself is identical either way; only browser bars differ.

## Online beta — honest limitation

GitHub Pages only serves static files; it cannot run a live game server. So online play
here is **direct phone-to-phone** using [PeerJS](https://peerjs.com/)'s public broker
(loaded from a CDN) just to introduce the two phones:

1. One player chooses **Online vs Friend**, taps **PLAY**, then **Create room**, and shares the 6-letter code.
2. The friend opens the same link, chooses **Online vs Friend**, taps **PLAY**, enters the code, taps **Join room**.
3. The host's phone is authoritative for physics and rules; the guest sends aim/power/spin/shoot
   intentions (all validated and range-checked) and both phones animate the shot.

Caveats: some Wi-Fi/mobile networks (strict NAT, carrier-grade NAT, firewalls) block
direct connections, the public broker can be down, and if the CDN script can't load the
online panel says so — **local modes keep working either way**. Room codes are not
passwords; anyone with the code could join, so share codes only with your friend and
create a fresh room each session.

**Reliable next step / Auto Match roadmap:** a small backend (for example Cloudflare
Workers + Durable Objects, or Firebase/Supabase realtime) that provides:

1. A **matchmaking queue** — tap Auto Match, get paired with another waiting player.
2. **Server-held rooms** — the backend relays (or authoritatively simulates) shots,
   replacing the PeerJS direct-connection beta and its NAT problems.
3. Optional accounts/profiles later (names, wins, friends list) — not required to play.

That needs an account and a little setup. Until it exists, Auto Match stays a disabled
"coming soon" button and room codes are the online option.

## Files

- `index.html` — home menu (modes, difficulty, city-table + cue pickers) + full-screen game screen
- `styles-v17.css` — original red/black/gold styling; landscape-first menu + game, compact translucent HUD overlays, portrait fallback layout
- `game-v17.js` — physics with real rolling/spinning balls (3D orientation, spin-down settle), pull-and-release shooting, adaptive high-resolution rendering, rules incl. scratch system, city tables,
  changeable cues, fine-aim ruler, fullscreen/orientation handling, difficulty AI, sound,
  effects, online beta, install prompt
- `manifest.webmanifest` + `icon.svg` + `sw.js` — installable PWA with versioned offline cache
- `.nojekyll` — tells GitHub Pages to serve the files as-is

Asset filenames carry the version (`styles-v17.css`, `game-v17.js`) and the service worker is network-first for the page, so phones cannot get stuck on a cached old version. The menu shows a small v17 label.
**When publishing a new version, bump the version** in `index.html` and `sw.js`
(`CACHE_VERSION`) together, so phones never mix a new page with stale styling.

No secrets, API keys, or personal data are in this repo. Keep it that way — never commit
passwords or tokens, especially in a public repo.
