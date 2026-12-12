# 🎱 8 Ball Red — Pool with Friends

A friendly 8-ball pool game that runs in the phone browser — no install, no build step.
Plain HTML/CSS/JavaScript (`index.html`, `styles.css`, `game.js`), made to be hosted free on **GitHub Pages**.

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

- **🌐 Online vs Friend** — room-code play on separate phones (beta, see below).
- **🤖 Vs Computer** — a simple AI that aims at a legal ball and pocket, with a little human-like error.
- **👥 Pass & Play** — 2 players on the same phone. Player 1 breaks.

Enter names on the home menu, pick a mode, tap **PLAY**. The menu shows your lifetime
wins/games (saved only in your own browser). In game, the scoreboard tracks games won;
**Rematch** keeps the score, **New game** resets it, 🏠 returns to the menu.

## Controls

- **Drag on the table** to aim (touch or mouse). The dashed line shows the cue-ball path,
  the ghost circle shows first contact, and the gold line shows where that ball should go.
- **◀ ▶ fine aim** buttons (hold to keep adjusting) or ←/→ arrow keys.
- **Red power bar** on the right: drag up for more power, down for less, then tap the big
  **SHOOT** button (or Space). The cue stick pulls back with power and lunges on the shot.
  You can't shoot while balls are moving.
- **Spin ball** under the power bar: drag the red dot to add english —
  top = follow through after contact, bottom = draw back, left/right = side spin that
  kicks off cushions. **Centre** resets it. (Simplified spin, but it changes real shots.)
- **Ball in hand** after a foul (and for the break): drag the cue ball to a free spot —
  behind the line on the break — then tap **Place ball here**.
- 🔊/🔇 on the menu toggles click/pocket sounds (generated in the browser, no audio files).
- The gold bar under the active player's card is a gentle 30-second turn timer —
  visual only, no penalty when it fills.

## Rules (simplified, friendly)

- The table is **open** after the break. The first ball legally pocketed *after* the break
  assigns solids (1–7) and stripes (9–15). Balls pocketed on the break don't assign groups.
- Pocket your own ball legally and you shoot again. Pocketing only your opponent's ball
  ends your turn (their ball stays down).
- **Fouls:** scratching (cue ball pocketed), hitting no ball, or hitting the wrong group
  first (including the 8-ball first on an open table). A foul gives your opponent
  ball-in-hand anywhere.
- Clear your group, then pocket the 8-ball to win. Pocketing the 8 early, or scratching
  while pocketing it, loses. An 8-ball on the break is re-spotted.
- No "rail after contact" or called-pocket rules in this version.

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

**Reliable next step:** a small backend (for example Cloudflare Workers + Durable Objects,
or Firebase/Supabase realtime) to hold rooms and relay/authoritatively simulate shots.
That needs an account and a little setup, and would replace the PeerJS beta.

## Files

- `index.html` — home menu + game screen structure
- `styles.css` — original red/black/gold mobile-first styling (portrait and landscape)
- `game.js` — physics (incl. simplified spin), rules, AI, sound, effects, and online beta
- `.nojekyll` — tells GitHub Pages to serve the files as-is

No secrets, API keys, or personal data are in this repo. Keep it that way — never commit
passwords or tokens, especially in a public repo.
