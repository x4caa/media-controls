# What we can show and control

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

1. Which fields the players on the phone fill in.
2. The dial's real key codes, including press.
3. Whether the dial still reaches the app while the phone is locked.
4. How album art looks in green.
