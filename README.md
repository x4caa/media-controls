# Media Controls

Shows what Spotify is playing on RayNeo iO glasses, with the cover, title, artist and progress. Needs Spotify Premium.

![Congrats by OsamaSon playing: cover, title, artist, time and progress bar in green on black](docs/playing.png)

*Drawn on a computer from the app's layout. The font and shades on the glasses can differ a little.*

- **Turn the dial:** previous or next track
- **Press the dial:** play or pause

The dial is not confirmed on real glasses yet. If they show "Unknown dial key", add that number to `src/dial.ts`.

## Install

1. Run `npm ci`, then `npm run build`.
2. In the RayNeo AI app, open profile > Developer mode > DevTool > Import RPK, and pick `build/media-controls.rpk`.
3. Open the app on the phone and follow its steps to connect Spotify. Spotify asks for a new login every 6 months.

## Develop

- `npm run dev -- --port 17892`: push live updates
- `npm test`: run the tests
- `npm run check`: check the types

[docs/research.md](docs/research.md) explains why it works this way.
