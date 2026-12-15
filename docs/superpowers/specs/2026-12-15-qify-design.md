# Qify: fair shared queue for Spotify, design

Date: 2026-12-15 · Status: draft for approval

## Intent

A group of friends in one room listens to one speaker. Today whoever holds the phone decides the music, or everyone dumps songs into a shared queue and the person with the most (or longest) songs dominates. Qify gives everyone a phone-based way to add songs to one shared queue where **fairness is measured in listening time**, not in number of songs: someone who adds a 20-minute track waits proportionally longer for their next turn than someone who adds a 2-minute track. Songs the room likes get cheaper for the person who picked them.

It should feel like a natural extension of Spotify, not a separate clunky website, and it must feel polished. The person asking explicitly does not want it to feel "sloppy".

## Goals

- Everyone in the room uses their own phone: join with a code/QR, search and browse the Spotify catalog, add songs with one tap.
- One merged queue ordered by a time-based fair scheduler (start-time fair queuing, below).
- Each person controls the order of their own songs (their "lane"); the scheduler only decides whose turn it is.
- Likes split a song's cost between the adder and the likers.
- Music keeps going while phones sleep or disconnect; only the playing device needs a connection.
- Looks and feels close to Spotify (dark UI, album art, familiar list layouts), installable to the home screen.
- Deployable and fully managed with Nix on the user's NixOS Hetzner server.

## Non-goals (v1)

- Remote / distributed listening (everyone hearing in sync on their own devices). Primary use is in-person, one speaker.
- Guests logging in with Spotify or using their private playlists / liked songs. Guests only browse the public catalog.
- Vote-to-skip, bidding/boosting, chat, accounts that persist between rooms.
- Native mobile apps.

## Anti-goals (failure even if it works)

- Feels sloppy: layout jumps, missing loading/empty/error states, tiny text, emoji standing in for icons, walls of explanatory text.
- Users need to understand an abstract "budget/airtime" concept to use it. The only number users see is *when* their song plays.
- Music stops or a wrong song is audible because of the app's timing.
- Imitates Spotify's own branding (logo as our identity, Spotify's name in ours).

## Constraints

- **Spotify Web API:**
  - The host needs Spotify Premium for playback control.
  - The API can add to Spotify's queue and read it, but **cannot remove or reorder** queue items. The app therefore keeps its own queue and hands Spotify only one song at a time (see Playback engine).
  - The app runs in Spotify's **development mode**, which since February 2026 means: the app owner must have an active Premium subscription (the app stops working if it lapses), **at most 5 allowlisted Spotify accounts** can authorize, and some endpoints are unavailable, including **artist top tracks**, new releases and bulk track lookups. Only hosts authorize, so the limit applies to distinct hosts, not guests. **Accepted:** expected use is 5 or fewer hosts, allowlisted by hand. Extended quota is realistically only available to businesses. The builder must check every endpoint used against Spotify's [February 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide) and later changelogs.
  - Spotify-owned editorial/algorithmic playlists are not available to new apps; user-made public playlists are.
  - Follow Spotify's developer branding/attribution guidelines (attribution and links back to Spotify where content is shown), without using Spotify's brand as ours.
- **Hosting:** NixOS server on Hetzner. Everything (dev shell, build, service, reverse proxy) via a Nix flake.
- **In-person:** One playing device (a speaker via Spotify Connect, a laptop, or the host's phone running Spotify). The host's phone is only a remote.

## Approaches considered

1. **Single SvelteKit app (Node) on an always-on server, SQLite, live updates to phones.** One TypeScript codebase, one service. **Chosen**: simplest to build and deploy, and Svelte makes the polished interactions (transitions, drag-reorder, undo toast) straightforward.
2. Separate Rust/Go backend plus SPA frontend. More robust in theory, but two codebases and an API contract to maintain for a few people in a room. Rejected as unnecessary overhead.
3. Rejected outright: serverless (cron granularity of ~1 min is too coarse to hand Spotify the next song on time) and running the server on the host's laptop at the party (same-Wi-Fi requirement, OAuth redirect issues, dies when laptop sleeps).

## Product

### Roles and rooms

- **Host:** logs in with Spotify (OAuth, authorization-code flow), creates a room, picks the playing device. The server stores the host's refresh token and drives playback from then on; the host's phone can sleep.
- **Guest:** opens the link or scans the QR, enters a display name, and is in. Identified by a session cookie; reopening the site returns them to the room.
- Room has a short join code (e.g. `KQ4T`) and a QR code.
- **Leaving is explicit only.** A member leaves by pressing *Leave room*, or the host removes them. Sleeping phones, closed tabs and lost signal never count as leaving.
- *My call:* a member who leaves is kept as an inactive record. Rejoining with the same session cookie restores their `committed`, so leaving and rejoining can't be used to skip the line. If someone has been gone long, `committed` is behind `V` anyway, so they lose nothing. Being removed by the host is **not** a ban. A second device or private tab can still create a second member; we trust friends in a room and don't prevent this.
- The host is also a participant with their own lane.
- *My call:* the room ends when the host ends it, or automatically after 12 hours with no playback.

### Screens (bottom tab bar: Now · Queue · Search · Mine · Room)

Approved mockups are in `docs/superpowers/specs/mockups/` (HTML fragments; open in a browser). `queue-tab.html` option **A** and `search-browse-mine.html` (v5) are the approved direction; `room-tab-early.html` shows the Room tab, which was not revised (its per-person "+/−" balances must be dropped, see below).

- **Queue:** the merged queue. Now-playing card at top (art, title, artist, who added it, progress). Then *Up next* (the locked song, marked with a lock icon) and *Later*. Each row: album art, title, adder's avatar/name, like count + like button, duration, and "in ~X min". Rows by other people have a like button. Your own unlocked rows have a drag handle (drag swaps them between your own slots; nobody else moves) and a ⋯ menu instead. *Changed after the first real test.*
- **Search:** header shows a pill *"You're up in ~X min"*. Search field, filter chips (All / Songs / Artists / Albums), top result, results. Under All: up to 5 songs, then Artists (3) and Albums (6) sections; a chip shows the rest. No playlists: Spotify only returns the songs of playlists the logged-in user owns (Feb 2026), and guests are not logged in. Each song row has a **+** button: **one tap anywhere on the row adds it**. The + turns into a ✓ for about 1.5 s and then reverts to + (adding the same song again is allowed). A toast confirms *"Added · plays in ~X min"* with **Undo**.
- **Artist / album / playlist pages:** Spotify-like browsing. Artist: hero and their albums/singles only. There is **no Popular/Songs section** (Spotify removed top tracks for development-mode apps, and the user chose to drop the section rather than substitute it). This differs from the mockup. Album/playlist: cover, title, track list, each track with +. The ETA pill stays visible while browsing.
- **Mine:** a card *"Your next song plays in ~X min"* (one line of label, one big number, nothing else). Below, *"In the queue · drag to reorder"*: your unlocked songs with a **drag handle (≡) on the left**, art, title, like count, and per-song ETA. Each row has a ⋯ menu (*Let next song go first*, *Remove from queue*); on touch screens, swipe or long-press also removes.
- **Room:** QR + code, the device playing, member list (name, avatar, host badge), *Leave room*. The host gets a ⋯ per member (remove) and playback controls (choose device, start, pause, skip). **No airtime/balance numbers** anywhere.
- **Now:** big now-playing view with art, progress, who added it, like button, "Open in Spotify" link. Below it, a **Lyrics** card (added after the first real test): lyrics come from LRCLIB (free, no key; Spotify has no lyrics API), fetched by the server and cached per song. Timed lyrics follow the song and light up the line being sung, scrolling it a third of the way down; scrolling by hand pauses that for 4 s. Untimed lyrics just show. No card when there are none. A button on the card opens the lyrics **full screen** (over the tab bar: song title at the top, bigger lines, progress at the bottom); it is a history entry, so Back, the phone back gesture, the chevron or Escape closes it.

"You're up in ~X min" (Search pill): the ETA of your first song in the queue; if you have none, the ETA a song would get if you added one now. "Your next song plays in ~X min" (Mine card): shown only when you have a song queued; with none, Mine shows just its empty state (the Search pill already answers "when would mine play").

### Look and feel

- Dark UI close to Spotify's (near-black background, album-art-forward rows, white/grey type), but with **our own accent color and name**. The mockups use a green that differs from Spotify's.
- Real SVG icon set (e.g. Lucide), no emoji in UI. Body text ≥ 13–14 px, secondary ≥ 12 px, nothing functional below 11 px; WCAG AA contrast.
- Installable PWA (manifest, icons, standalone display) so it opens full-screen from the home screen.
- Polish requirements: skeletons/loading states for search and pages, empty states (empty queue, no results), error states (Spotify unreachable, device offline), optimistic updates with rollback, no layout shift when art loads, smooth reorder and toast animations, tap targets ≥ 44 px.

## Queue logic

### Model: start-time fair queuing over lanes

Terms (internal only, never shown to users):

- `V`: the room's virtual time. Seconds of listening time, monotonic.
- Each member `u` has `committed[u]`: virtual time up to which their already-locked songs have used the speaker (including like shares, below).
- Each member has a **lane**: an ordered list of their unlocked songs, in an order they choose.
- `laneOpenedV[u]`: the value of `V` at the moment u's lane went from empty to non-empty. It preserves "arrival time" so reordering or the passage of time cannot game the position.

Computing start tags for u's lane (songs `s1..sn` in lane order):

```
start(s1)  = max(laneOpenedV[u], committed[u]) + pendingShares[u]
finish(sk) = start(sk) + cost_to_adder(sk)
start(sk+1) = finish(sk)
```

The **merged queue** is all lanes' songs sorted by `start`. Ties are broken by the real time the song was added, then member id. Tags of unlocked songs are recomputed from current state whenever anything changes (add, remove, reorder, like, leave), so the queue the users see is always a pure function of the state.

When a song is **locked** (handed to Spotify), its tags are frozen. `committed[adder]` becomes its finish tag, and each liker's `committed` increases by their share (see Likes). The song leaves its lane, and the adder's `laneOpenedV` is then irrelevant because `committed` takes over (if the lane empties, the next add sets `laneOpenedV` again).

`V` = the start tag of the song currently playing. When the queue runs empty and playback idles, `V` advances to the maximum `committed` of all members, so nobody carries "debt" into a fresh start.

Consequences (intended):

- Someone who has not queued anything gets `start = V` and goes to the front of the next round.
- A long song is allowed to play soon, but pushes that person's next song back by its length ("pay after").
- There is **no banking**: being idle never earns more than "next in line". *My call*, to prevent hoarding; it replaces the earlier "cap" idea because it is the cap at zero.

### Cost and likes

- A song's cost is its duration, split equally between the adder and everyone who liked it: `share = duration / (1 + likers)`.
- `cost_to_adder` (used in the adder's tags) = share. Recomputed live while unlocked, frozen at lock.
- `pendingShares[u]` is the sum of u's current shares in unlocked songs they've liked. It is part of u's start tags (above), so a like **immediately** moves the liker's own songs later, for everyone viewing the queue. The ETAs therefore always match the actual queue. *My call.*
- At lock, each liker is charged for real: `committed[liker] = max(committed[liker], V) + share`. The `max` with `V` makes a like cost something even for someone who has been idle; otherwise idle members could like songs for free. *My call*, consistent with "no banking".
- You cannot like your own song, or a locked or playing song. Unliking is allowed until lock.

### Leaving

- When a member leaves (or is removed by the host):
  - Their unlocked songs with **zero likes** are removed.
  - Their unlocked songs **with likes** stay: frozen at their current start tag, with cost split between the remaining likers only (the leaver pays nothing further).
  - Their likes on other people's songs are removed (those songs' remaining payers pay larger shares).
  - Their locked song (if any) plays as planned.
- If an orphaned song later loses all its likers, it is removed.

### Let the next song go first

- The adder alone decides, also for a liked song (likers pay the same; asking them would stall the action, since the next song locks 30 s before it plays). *User decision after the first real test.*
- The song moves one place back in the merged queue, behind the song that was next: it stores that song's sort position and sorts just after it. Tags and costs are untouched, so nobody else's place or cost changes. A lane always keeps its own order: if the next song is the adder's own, the two swap in the lane (the other song takes over the passed position).

### Undo / remove

- Undo in the toast, or removing from Mine, deletes an unlocked song. Locked songs cannot be removed.

## Playback engine (server)

Runs per active room on the server, independent of any phone.

- Polls Spotify's playback state (`GET /me/player`) every ~3 s, and ~1 s when less than 45 s remain in the current track.
- **Lock at T−30 s:** when the current track has ≤ 30 s remaining (`duration_ms − progress_ms`, from Spotify's own report, so pause/seek are handled automatically), take the head of the merged queue, lock it, and `POST /me/player/queue` it. Exactly one song is ever in Spotify's queue from us at a time.
- When the reported track changes to the locked song, mark it playing and set `V`.
- **Room states** (*my call*):
  - **Not started:** the engine watches Spotify from the moment the room is created but never touches playback. If the host starts music in Spotify itself (app, Control Center), the room goes **live** without interrupting it, and our queue takes over 30 s before that track ends. *Changed after the first real test.* Otherwise the host presses **Start**, which calls start-playback with the head song on the chosen device (locked at that moment), and the room becomes **live**.
  - **Live:** the T−30 s lock rule runs. Any track we didn't send (the host's own pick, or Spotify autoplay after our queue ran dry) is a foreign track. We let it play, and at T−30 s our next song is queued after it. So autoplay fills silence and gets replaced naturally once someone adds a song.
  - **Live, nothing playing** (Spotify stopped, with no autoplay): when the queue is non-empty, the engine **auto-starts** playback on the last-used device. A guest adding a song never meets silence.
  - **Paused by host:** set when the host presses Pause in Qify, or when Spotify reports a pause partway through a track. A track that ran to its end and stopped counts as "nothing playing" instead. No locking and no auto-start until the host resumes.
  - **Idle** (for the `V` reset): our queue is empty and our last locked song has finished.
- **Host override:** if Spotify reports a track we didn't send (the host played something manually), don't charge anyone and don't interfere. Our locked song is still in Spotify's queue and will play after it. *Builder:* if a locked song is not seen playing within a reasonable window after it should have started (e.g. the host cleared the Spotify queue or started an album), mark it lost, unfreeze/refund its charges, and return it to the head of the queue. *Built:* the deadline moves with the current track until the song is due; after that the engine checks Spotify's queue (`GET /me/player/queue`) and only refunds if our song is no longer in it.
- **Host skip:** skips the current song; no refund (*my call*, keep v1 simple).
- **Paused:** nothing is locked while paused.
- Spotify errors (device gone, token expired, rate limit 429) surface to the host's Room tab as a clear state, retry with backoff, and refresh the token automatically.

## Architecture

- **SvelteKit** with `adapter-node`, TypeScript.
- **Live updates:** Server-Sent Events from the server to each phone (room state snapshots/diffs); mutations via POST endpoints / form actions. *My call:* SSE over WebSockets because it works with plain `adapter-node` without a custom server, and the traffic is server→client except for discrete actions.
- **Queue logic as a pure module** (`state + event → state`, plus `mergedQueue(state)` and `eta(state, now)`), with no I/O, heavily unit-tested. The playback engine and HTTP layer call into it.
- **Persistence:** SQLite file in the service's state directory. Rooms, members, songs, likes, frozen tags, `V`, `committed`, host tokens. On restart, engines resume from the database.
- **Spotify catalog for guests:** client-credentials token (app-level) for search, artists, albums and public playlists, so guest browsing doesn't depend on the host's token. The host's user token is only used for player endpoints.
- **Sessions:** signed cookie per member; host session additionally tied to their Spotify identity.

## Nix / deployment

- `flake.nix` provides:
  - `devShells.default`: Node (LTS), package manager, sqlite, anything else needed to develop and test.
  - `packages.default`: the built app (e.g. `buildNpmPackage` or pnpm equivalent with fixed dependency hash).
  - `nixosModules.default`: `services.qify` with `enable`, `port`, `domain`/public URL, `environmentFile` (holds Spotify client id/secret and the session secret, so it works with sops-nix, agenix or a plain file), runs as a systemd service with `DynamicUser` and `StateDirectory=qify` for the SQLite file, and hardening options.
  - `checks`: unit tests and type check, runnable with `nix flake check`.
- Reverse proxy with TLS (nginx or Caddy with ACME) configured in the module or documented as a snippet. *Builder's choice* of which; match what the server already uses if known.
- Spotify app redirect URI: `https://<domain>/auth/callback`.

## Left to the builder

- Library choices (SQLite driver, ORM or not, drag-and-drop, icon package), DB schema, file layout.
- Exact polling cadence and backoff numbers within the ranges above.
- Visual details within the approved mockups and the look-and-feel rules.
- Lost-song detection window.
- Tests: pure queue-logic unit tests are mandatory (ordering, ties, likes, leave, reorder, lock); a fake Spotify player for engine tests is strongly recommended.
