# Media Controls

Shows what Spotify is playing on RayNeo iO glasses, and controls it with the dial. No other app is needed.

- Turn the dial for the previous or next track. One flick skips one track. Press it to play or pause.
- Shows the cover, title, artist, progress and time.
- Needs Spotify Premium. Works with music and podcasts on any device that your Spotify account is playing on.

## Install

1. `npm ci`, then `npm run build` makes `build/media-controls.rpk`.
2. RayNeo AI app > profile > Developer mode > DevTool > Import RPK.

Or `npm run dev -- --port 17892` to push live updates (the other two apps use 17890 and 17891).

## Connect to Spotify

The phone page shows the steps whenever Spotify is not connected. Spotify ends a login after 6 months, and then only the
last two steps show again.

RayNeo's app on Android answers -1 (UNAVAILABLE) when asked to open a browser, and once did so for copying too. So the
steps use a login link to paste into the browser, and have boxes to copy from and paste into by hand.

## Code

- `src/spotify.ts`: login (PKCE, so there is no secret) and requests. The login is saved only in this app's storage.
- `src/store.ts`: what the screens show, and when Spotify is asked. That is every 5 seconds while playing, 10 otherwise,
  and also when a track ends and after a command. It stops while neither screen shows.
- `src/cover.ts`: downloads the cover, and makes it grey and 176 px so that the glasses accept it.
  It is shown at half strength to save battery.
  It is drawn on a canvas, because `AsyncImage` closed the app on real glasses.
- `src/dial.ts`: reads the dial. Its key codes are guesses, because RayNeo does not document them. The glasses show
  "Unknown dial key" and the number for any other key, so that it can be added there.

`npm test` runs the tests, and `npm run check` checks the types.

## Not tested yet

The Spotify login and the song screen have run on a real phone and iO glasses. The dial has not been confirmed: its key
codes in `src/dial.ts` are guesses, and every key it sends is logged. See [docs/research.md](docs/research.md) for what
was looked into and why it works this way.
