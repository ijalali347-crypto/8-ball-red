# 🎱 8-Ball Pool Friends

A friendly 8-ball pool game that runs in the phone browser — no install, no build step.
Plain HTML/CSS/JavaScript (`index.html`, `styles.css`, `game.js`), made to be hosted free on **GitHub Pages**.

## Play it

Once GitHub Pages is enabled for this repo (Settings → Pages → deploy from `main`, root folder),
open the Pages link on any phone and share that link with friends.

To run locally:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Modes

- **2 players — same phone:** pass-and-play. Player 1 breaks.
- **Me vs computer:** a simple AI that aims at a legal ball and pocket, with a little human-like error.
- **Online beta — room code:** direct phone-to-phone play (see below).

Set player names in Game setup. The scoreboard tracks games won; **Rematch** keeps the score,
**New game** resets it.

## Controls

- **Drag on the table** to aim (touch or mouse). The dashed line shows the cue-ball path,
  the ghost circle shows first contact, and the yellow line shows where that ball should go.
- **◀ ▶ fine aim** buttons (hold to keep adjusting) or ←/→ arrow keys.
- **Power slider**, then the big **SHOOT** button (or Space). You can't shoot while balls move.
- **Ball in hand** after a foul (and for the break): drag the cue ball to a free spot —
  behind the line on the break — then tap **Place ball here**.
- 🔊/🔇 toggles the click/pocket sounds (generated in the browser, no audio files).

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

1. One player chooses **Online beta**, taps **Create room**, and shares the 6-letter code.
2. The friend opens the same link, chooses **Online beta**, enters the code, taps **Join room**.
3. The host's phone is authoritative for physics and rules; the guest sends aim/shoot
   intentions and both phones animate the shot.

Caveats: some Wi-Fi/mobile networks (strict NAT, carrier-grade NAT, firewalls) block
direct connections, the public broker can be down, and if the CDN script can't load the
online panel says so — **local modes keep working either way**. Room codes are not
passwords; anyone with the code could join, so share codes only with your friend and
create a fresh room each session.

**Reliable next step:** a small backend (for example Cloudflare Workers + Durable Objects,
or Firebase/Supabase realtime) to hold rooms and relay/authoritatively simulate shots.
That needs an account and a little setup, and would replace the PeerJS beta.

## Files

- `index.html` — page structure
- `styles.css` — mobile-first styling (portrait and landscape)
- `game.js` — physics, rules, AI, sound, and online beta
- `.nojekyll` — tells GitHub Pages to serve the files as-is

No secrets, API keys, or personal data are in this repo. Keep it that way — never commit
passwords or tokens, especially in a public repo.
