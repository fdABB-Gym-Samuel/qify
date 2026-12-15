# SDD ledger — plan: docs/superpowers/plans/2026-12-15-qify.md
Spec: docs/superpowers/specs/2026-12-15-qify-design.md
Branch: build/qify (base 0dccb43 docs commit on main)

## Pre-flight scan
| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| T1 self | creates git repo, .gitignore | Controller already ran git init + .gitignore on build/qify. Ruling: T1 skips git init and extends existing .gitignore — harmless. |
| T1→T2,T3 | types.ts/tags.ts (Song, QueueState, computeTags, mergedQueue) | consistent |
| T3 self | lock test: A1 not head because B1 start 0 < 90 000 | Ruling: plan amended (Bob committed=1 000 000) — spec rule "lock must be head" wins — if wrong only a test fixture changes. |
| T2/T3→T4 | apply, QueueEvent, etas, nextEtaFor | consistent |
| T4→T6 | Room['status'], hub.update patch incl engine/engineError/nowPlaying | consistent; EngineState defined in T6, stored as engine_json from T4 ('{}' initially) |
| T5→T6 | PlayerApi, PlaybackSnapshot, SpotifyError.reason | consistent |
| T5→T7 | CatalogTrack.uri → Song.trackUri mapping in add action | Ruling: T7 maps uri→trackUri, id→Song.id is new uuid — naming differs by design. |
| T6→T7 | EngineRunner.poke/hostCommand | consistent |
| T7→T8–T10 | HTTP contract, RoomView | consistent; `devices` action returns JSON (explicit exception to 204) |
| T8→T9,T10 | TrackRow, format.ts | consistent |
| T9 self | AddButton test needs jsdom + @testing-library/svelte | added in T9 itself |
| T12 self | checks.unit must run svelte-kit sync before svelte-check | implementer detail |
| All | Node not global; nix develop -c | consistent |

## Rulings
- Ruling: work on branch build/qify in place instead of a separate worktree — fresh repo, nothing else on it — cost if wrong: none.
- Ruling: repo-local git identity set from the user's account email for authorship.

## Progress
Task 1: complete (commits 6ede4e4..cf058b4, review clean). Note: kit config lives in vite.config.ts (SvelteKit 3 scaffold, no svelte.config.js). Minor parked: payers() doesn't de-dupe adder-in-likers (reducer must forbid self-like, T2).
Task 2: complete (commits cf058b4..2701843, review clean). Minor parked: remove() lets a rejoined adder delete their own orphan; orphan multi-liker split untested.
Task 3: minor (deferred): idle has no guard when lockedId !== null
Task 3: minor (deferred): eta.test.ts:65 no-op line; test helpers duplicated across test files; tests mutate state directly; no playing-monotonic test
Task 3: fix round 1/5 (2 addressed, 0 open; commits 2185bd1..bde135f)
Task 3: complete (commits 2701843..bde135f, review clean)
Ruling: Room lacks deviceName (view falls back to id) — Task 6 adds deviceName to Room/update patch from PlaybackSnapshot — cost if wrong: small UI label.
Task 4: minor (deferred): dispatch/update mutate memory before save (divergence on save failure); update saves whole JSON each poll even for nowPlaying-only patches (carry to T6); room cache/subscriber sets never evicted; JSON.parse unguarded; restart test lacks playingId; tests don't close DB; no RED captured
Task 4: fix round 1/5 (1 addressed, 0 open; commits 8b745e4..f2e83f8)
Task 4: minor (deferred): broadcast catch swallows errors silently (log before drop)
Task 4: complete (commits bde135f..f2e83f8, review clean)
Ruling: controller untracked .impeccable/ cache (tool artifact, not code) in its own chore commit.
Task 5 note: playlists dropped (Feb-2026 guide: only user's own playlists return items) — Task 9 must drop Playlists chip/route; tell user at end.
Ruling: Task 5 interface drift accepted — authorizeUrl(app,state), exchangeCode(app,code,f,now), refresh(app,rt,f,now), HostTokens(db,app,fetch,now) + save(), createCatalog(...) — injecting app config is cleaner; later dispatches use shipped signatures.
Ruling: config reads process.env (Kit 3 deprecates $env/dynamic/private) but must load .env in dev via process.loadEnvFile when present, and fail fast on missing required vars when used — cost if wrong: dev ergonomics only.
Ruling: catalog passes market from env SPOTIFY_MARKET (default "US", README tells user to set their country) so is_playable is populated — cost if wrong: some tracks wrongly shown/hidden until set.
Task 5: minor (deferred): Retry-After missing → 0 not undefined; HostTokens concurrent refresh race; exchangeCode accepts missing refresh token; non-JSON 200 → SyntaxError; helpers.ts test fake in src; album() truncates at 50 tracks; no auth failure-path tests
Task 5: fix round 1/5 (4 addressed, 0 open; commits c2ef3ff..9dfb6b0)
Task 5: complete (commits 5b3a972..9dfb6b0, review clean). Carry: createCatalog(..., market) must get config().market (T7).
Ruling: T6 concerns 1-2 accepted (seek-back >5s same uri marks locked playing early; stopped-with-locked plays directly, stray Spotify queue copy counts as foreign/uncharged) — cost: rare odd replay, no fairness damage. Carry to T7: boot must call runner.start for liveRoomIds() and on Start.
Task 6: minor (deferred, FINAL REVIEW SHOULD FIX #1): track stopped near its end (e.g. 179.6/180 s) classified as mid-track pause → room paused → silence; add end tolerance (~3 s)
Task 6: minor (deferred): host-command engineError cleared by immediate poke tick (API must surface rejection); stale state flicker after pause/resume; seek-back doesn't move expectedStartAt → possible double queue; skip right after lockAndPlay loses song; duplicated engine-field update runner/plan; no runner-level restart test; not_started rooms never auto-end
Task 6: complete (commits 9dfb6b0..71fe3cf, review clean)
Ruling: T7 Important 1 (plan-mandated add {track}) — spec's fairness depends on true durations, so the server must resolve tracks itself: add body becomes {uri}; catalog gains track(id) via GET /v1/tracks/{id}?market (single lookup, not the removed bulk endpoint); playability re-checked. Cost if wrong: one extra Spotify call per add.
Task 7: minor (deferred): addedAt uses Date.now not app.now; /?error=auth must be handled by landing (T8); devices also GET; prettier not run; oauth state non-timing-safe compare; events test doesn't assert second chunk
Task 7: fix round 1/5 (3 addressed, 0 open; commits ac0cdbe..3e3b9e6)
Task 7: complete (commits 71fe3cf..3e3b9e6, review clean). Carry: add body is {uri}; imports are relative (no $lib in this Kit version).
Ruling: Now tab shows like count without a like button — spec forbids liking a playing song; the spec list item "like button" yields to the rule. Cost if wrong: add button later.
Ruling: join page styling + landing polish assigned to Task 10 dispatch (unstyled after T8).
Task 8: minor (deferred): client clock skew affects progress (use server offset); rapid like toggles race on pending overlay; silent like rollback; SSE retry never backs off when probe succeeds but stream fails; queue eta label expression messy
Task 8: complete (commits 3e3b9e6..01a3650, review clean)
Task 9: minor (deferred): stale search result can land (missing aborted check in success handler — 1 line, give to T11); toast/add flow lacks unit tests; search errors all same message; vitest server project exclude replaces defaults
Task 9: open: real-Spotify verification impossible without user's credentials — report to user at end
Task 9: complete (commits 01a3650..138ccfe, review clean)
Task 10: note for final review: Start failure leaves room status live (runner sets live before play succeeds) — host sees Pause/Skip instead of Start; fix in runner.
Task 10: minor (deferred): join page stale error flash during resubmit; own-song remove has no confirm (two-step reveal only); Sheet lacks focus trap/inert; Mine shows "Next" with empty queue; hard-coded colors #9fd8b5/#b02f35
Task 10: fix round 1/5 (1 addressed, 0 open; commits bc17613..15ede6b)
Task 10: complete (commits 138ccfe..15ede6b, review clean)
Ruling: T11 polish pass also takes UI minors: T9 stale search aborted check; T10 join stale-error flash, Mine empty-queue "Next" copy, hard-coded colors → tokens.
Ruling: T11 Mine card hidden when no songs — accepted (controller assigned the choice; less copy, Search pill carries the info); spec amended in its own docs commit. Cost if wrong: restore card.
Task 11: minor (deferred): join input editable while submitting can suppress the new error; search field right padding 0; Art fade 220ms; statusbar scrim only under /r
Task 11: complete (commits 15ede6b..a2e8a68, review clean)
Task 12: minor (deferred): origin→vhost host parsing fragile (trailing slash/port; assert https when nginx); environmentFile types.path allows store-copied secrets (use pathWith absolute/inStore=false or str); no Host/X-Forwarded headers; VM restart check doesn't prove data persists; checks x86_64 only; extra hardening flags
Task 12: complete (commits 8e108d6..a86b45b, review clean)
Final review: 1 Critical, 2 Important, 1 fix-now, 3 minors sent to one fix wave (final-findings.md)
Final fix wave: 7 addressed, 0 open (commits a86b45b..e3f38f6). Ruling: accepted fixer's Critical-1 mechanism (deadline tracks current song until due, then GET /me/player/queue before refunding) over the finding's suggestion — spec requires cleared-queue recovery. Cost if wrong: one extra Spotify call per overdue tick.
Final: minor (deferred): persistent upcoming() failure stalls engine (treat failure as refund); two now() calls in lost check; pause in last 3 s with locked song may double-hear; album's own upcoming tracks loosen lost check; unknown 403 on pause treated as already paused
