# What we can show and control

Decided on 2026-12-29: Spotify only, through its web API (route 1 under "Without a separate helper app"), and turning
the dial to skip with a press for play or pause. The Android helper parts below are kept for reference.

Checked on 2026-12-29 against `@rayneo/rapp-pack` 1.0.0 (its bundled docs and types) and the Android 14 (API 34)
sources. Nothing here has been run on a phone or glasses yet unless it says so.

## RayNeo SDK alone: not possible

- There is no API for the playing track, media sessions or notifications of other apps.
- `audioPlayback` only controls audio that the RayNeo app itself plays.
- So an Android helper has to read the media and pass it on over 127.0.0.1.

## Android helper: what it can read

`MediaSessionManager.getActiveSessions()` lists every active player, most important first. It works for any app with
notification access turned on, which is the same switch Better Navigation's helper uses.

| Information | Source | Notes |
|-|-|-|
| Title, artist, album | `MediaMetadata` | Each player decides what it fills in |
| Track length | `METADATA_KEY_DURATION` | Can be missing, for example on live streams |
| Playing, paused, buffering, error | `PlaybackState.getState()` | |
| Position | `getPosition()`, `getLastPositionUpdateTime()`, `getPlaybackSpeed()` | Not sent every second. Work it out from these three |
| Album art | `METADATA_KEY_ALBUM_ART`, `METADATA_KEY_ART`, or their `_URI` fields | See below |
| Player app | `getPackageName()` | |
| Which buttons work | `PlaybackState.getActions()` | Hide or ignore what the player does not support |
| Extra buttons, such as like or shuffle | `getCustomActions()` | Different in every player |
| Queue | `getQueue()` | Optional, may be empty |
| Volume and maximum volume | `getPlaybackInfo()` | |

Genre, year, track number, composer and rating fields also exist, but are optional. There is no lyrics field.

## Android helper: what it can control

`MediaController.getTransportControls()` has play, pause, next, previous, seek, rewind, fast forward, speed, rating, pick
from queue and custom actions. `adjustVolume()` and `setVolumeTo()` change the volume, unless the session has fixed volume.
A player can ignore any action that it does not support.

## The dial

| Move | Can the app use it? |
|-|-|
| Turn either way | Yes, as a `KeyEvent` in `UIScene.onInputEvent`. Zooming out this way worked on real glasses in Better Navigation |
| Press | Expected: the SDK guide uses it for confirm and play/pause. Not confirmed on glasses yet |
| Double press | No. The glasses use it for a shortcut the user picks (RayNeo AI by default) |
| Long press | No. The glasses use it to go back to the Dashboard |

The SDK does not document the key codes, and its guide says not to guess them from Android or keyboard values.
`readDial` in Better Navigation is such a guess, so log the real codes on the glasses before relying on them.

So the app has three inputs: left, right and press. Ways to use them:

1. Turn to highlight previous, play/pause or next, and press to do it. Covers the most, and a bumped dial does nothing.
2. Turn for volume, press for play/pause. Fastest, but there is no way to skip.
3. Turn to skip, press for play/pause. A bumped dial changes the song.

## The display

- 540 x 220, black and one green (`#44FF66`). Keep content within x 16 to 524 and y 8 to 212.
- The SDK guide asks for text of at least 18 px, two text sizes and three separate visual items at most.
- Album art can be shown: `imageLoader.registerImage()` takes PNG or JPEG bytes and `imageLoader.render()` can make it
  grayscale and raise the contrast. It would be green only, and the guide advises against relying on pictures. How it
  looks on the glasses is not tested.
- Better Navigation found that sending drawings during movement jitters. Animate the progress bar on the glasses and
  resend only when the track, state or position jumps.

## Still to test on the devices

1. Logging in by pasting the address, on the phone.
2. Turning and pressing the dial, and how the cover looks in green.
3. Whether the app keeps updating, and the dial still works, while the phone is locked.

# Without a separate helper app

Checked on 2026-12-29. The SDK has no Bluetooth, intent, notification or media session API, so a RayNeo app can only reach
the media over a network connection. None of these routes has been tried yet.

## 1. Spotify's web API

- Works from the RayNeo app alone: it is HTTPS on port 443, which RayNeo allows for hosts listed in `networkHosts`.
- Has track, artist, album, art, position, length, play, pause, next, previous and volume.
- The login lasts 6 months, then you log in again.
- Only sees Spotify. The owner of the API key needs Spotify Premium, and control needs Premium too.
- It has to ask repeatedly, and Spotify does not publish its limits, so changes made elsewhere show up late.
- The address RayNeo's `externalLinks` login returns to is not documented, and Spotify needs it registered. So the app uses
  `http://127.0.0.1:8888/callback`, which opens nothing, and the login code is copied from the browser's address bar.

## 2. Put it in Nav Helper, which is already installed

- Not helper-free, but nothing new to install. Nav Helper already has notification access, which media sessions need.
- Works with every player and has everything listed in the tables above.

## 3. Android's debugging service (ADB)

- The RayNeo app would connect to the phone's own debugging port on 127.0.0.1 and run commands as Android's `shell` user.
- Checked on an Android 14 emulator: `shell` holds `MEDIA_CONTENT_CONTROL`, and `cmd media_session` has play, pause, next,
  previous and volume. `dumpsys media_session` lists sessions. Expected but not checked: it shows title, artist, album,
  state and position, but not length or art. Those would need a small program copied over and run through ADB.
- Setup: run `adb tcpip 5555` from a computer. A phone restart turns it off again.
- Wireless debugging cannot replace that: it needs a client certificate, which RayNeo's `tls` does not support.
- Not known: whether RayNeo allows an unencrypted connection to 127.0.0.1. Better Navigation only uses encrypted ones.
  Test: connect to a closed port. "Connection refused" means it is allowed, a permission or policy error means it is not.
- Risk: the RayNeo app would hold a key with wide control of the phone, and the port is reachable from the Wi-Fi
  network. New devices still need approval on the phone's screen.

## Ruled out

- `audioPlayback`, app functions, `externalLinks` and widgets: none of them can see or control other apps' media.
- Newer SDK: 1.0.0 is the latest on npm.
