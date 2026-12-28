# HIDE N SEEK

A free 3D hide and seek game for ten players: one finder, nine hiders, five big maps. It runs in the browser and on Android, with no server.

## Put it online with GitHub Pages

`docs/` is the whole website. Open **Settings > Pages**, choose **Deploy from a branch**, branch `main`, folder `/docs`, and save. A minute or two later it is at `https://abhishekjirale22.github.io/HIDE-N-SEEK/`.

Players find each other through free public message services (EMQX, HiveMQ, Mosquitto) and then connect directly to the match host. If a network blocks that, a relay or the message services carry the match. Usernames, coins and items are saved on each player's device.

## Rules

- 1 minute to hide. The finder waits in a locked room.
- 3 minutes to find. Near a hider, the CATCH button appears.
- One of two modes is picked at random: caught hiders **join the finders**, or are **out** and spectate.
- 10 coins a catch, 100 for the finder who finds everyone, 40 for hiders who joined, 60 for each hider never found.

## Change it

| File | What it does |
| --- | --- |
| `public/data.js` | Times, speeds, rewards, modes, shop items and levels |
| `public/world.js` | The five maps, hiding places, collision and movement |
| `public/sim.js` | Match rules and bots |
| `public/gfx.js`, `audio.js` | Characters, effects, sound and music |
| `public/main.js`, `index.html` | Screens and controls |
| `public/net.js`, `p2p.js` | Online play |
| `public/site.html` | The website's front page |
| `android/` | The Android app |

Never reorder the shop items, because their order is what gets saved. After a change run `node test/core.js`, `android/build.sh`, `python3 build-pages.py`, then push.

Keep `android/release.jks` and `android/release.pass` private and backed up. Updates to the app install only when signed with the same key.
