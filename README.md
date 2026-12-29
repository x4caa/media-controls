# Media Controls

Shows what is playing on your phone on RayNeo iO glasses, and controls it with the dial.

Status: research done, no app code yet. See [docs/research.md](docs/research.md).

## Planned parts

- `phone-helper/`: Android app. Reads the active media session and serves it on 127.0.0.1.
- `glasses-app/`: RayNeo app. Draws the current track and sends dial actions back to the helper.

The helper is needed because the RayNeo SDK cannot see media from other apps. Better Navigation works the same way.
