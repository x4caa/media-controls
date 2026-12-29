# Media Controls

Shows what Spotify is playing on RayNeo iO glasses, and controls it with the dial. No other app is needed.

- Turn the dial to choose previous, play or pause, or next. Press it to do that.
- Needs Spotify Premium. Works with music and podcasts on any device that your Spotify account is playing on.

## Install

1. `npm ci`, then `npm run build` makes `build/media-controls.rpk`.
2. RayNeo AI app > profile > Developer mode > DevTool > Import RPK.

Or `npm run dev -- --port 17892` to push live updates (the other two apps use 17890 and 17891).

## Connect to Spotify, once

1. In Media Controls on the phone, tap Copy redirect address.
2. On developer.spotify.com/dashboard, tap Create app. Any name works. Paste the address as the redirect URI, and pick
   Web API if it asks.
3. Copy the app's Client ID, go back and tap Paste.
4. Tap Log in and agree. The browser then shows a page that cannot open, which is expected.
5. Copy that page's whole address, go back and tap Paste.

Spotify ends a login after 6 months. Then repeat steps 4 and 5.

## Code

- `src/spotify.ts`: login (PKCE, so there is no secret) and requests. The login is saved only in this app's storage.
- `src/store.ts`: what the screens show, and when Spotify is asked. That is every 5 seconds while playing, 10 otherwise,
  and also when a track ends and after a command. It stops while neither screen shows.
- `src/GlassesScene.ts`: the glasses screen. The glasses move between the buttons themselves, so no dial key codes are
  guessed. Keys they pass on are logged as "dial: key".

`npm test` runs the tests, and `npm run check` checks the types.

## Not tested yet

Nothing has run on the phone, the glasses or with a real Spotify login. See [docs/research.md](docs/research.md) for what
was looked into and why it works this way.
