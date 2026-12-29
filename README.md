# Krocco Pinball by Ogbe

Play: https://0gbe.github.io/krocco-pinball/

A browser pinball game by Ogbe (@_0gbe), themed entirely on the art posted by the Krocco collection, @keepitkrocco (created by @MeowMrkat). Runs on desktop and phones, portrait or landscape.

## Features
- Full swamp table: flippers, plunger, lily-pop bumpers, slings, lily loop and mangrove orbits, ramps, K-R-O-C lanes, KROC drop targets, multipliers, combos, ball save, multiball, missions/modes, tilt and nudge, pause, 3 balls.
- Krocco Warp bonus: shoot the warp hole (or finish the warp sequence) and a swirling tunnel warps you to a trippy psychedelic bonus table with firefly rain, big payouts and a 30 second timer, then warps you back with ball save.
- Pick your Krocco on the menu: Classic, Party, King, Gold, Pink, each with a small perk.
- Custom swamp sounds synthesized in the browser (croc chomps, splashes, bubbles, croaks, warp whooshes) plus a looping chill swamp groove. Sound unlocks on the first tap on iPhone/iPad, uses the playback audio session so the silent switch does not mute it, and resumes after interruptions. SOUND button toggles everything.
- Online high scores: after a qualifying game, enter your X handle (with or without @) and optionally attach a picture of your Krocco. The picture is shrunk on your device to a 64x64 thumbnail and shown small next to your @handle, which links to x.com. All Time / Week / Today tabs. HIGH SCORES is on the main menu.

## High score storage
Scores, handles and thumbnails are stored in one public JSON document on MantleDB (https://mantledb.sh/v2/ogbe-krocco-pinball-7f3a/scores), which needs no key and allows browser access. The earlier games use LootLocker leaderboards, but no dedicated Krocco boards exist there and LootLocker boards cannot be created with the public game keys, and LootLocker entries cannot carry an image. Each submission reads the document, merges, writes and verifies, retrying if someone else wrote at the same moment. Scores that cannot be sent are queued on the device and retried. If the network is down the board shows the scores saved on that device.

Handles are limited to letters, numbers and underscore (max 15). Thumbnails must be small JPEG/WebP/PNG data URLs. The board keeps the top 60 all-time plus recent entries, up to 120.

The Krocco collection has not launched, so there is no token metadata to look up by token number; players attach their own Krocco picture instead.

## Art
All characters and backgrounds come from @keepitkrocco posts and profile art, background removed and recomposed for the table. Ogbe's own blue helmet Krocco is on the main menu.

## Files
- index.html
- js/assets.js — embedded art
- js/font.js — embedded Fredoka font (SIL Open Font License)
- js/config.js — score store URL
- js/sounds.js — sound synthesizer
- js/game.js — game

The editable source with separate image files is kept locally in src/.
