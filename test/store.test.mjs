import assert from 'node:assert/strict'
import {mock, test} from 'node:test'
import {json, load} from './load.mjs'

const track = (more = {}) => ({
  is_playing: true, progress_ms: 60_000, currently_playing_type: 'track',
  item: {name: 'Song', duration_ms: 200_000, artists: [{name: 'Band'}]}, ...more,
})

/** Starts the app with a stand-in Spotify and a clock that only moves when told. */
async function begin(first = track(), loggedIn = true) {
  const app = await load('store')
  const {control, storage} = app.shim
  if (loggedIn) {
    await storage.set('client', 'a'.repeat(32))
    await storage.set('refresh', 'r')
  }
  const spotify = {player: first, status: 200, command: 204, headers: {}, cover: () => new Response('jpeg')}
  control.answer = (address, {method} = {}) => {
    if (address.startsWith('https://i.scdn.co/')) return spotify.cover(address)
    if (address.includes('/api/token')) return json(200, {access_token: 't', expires_in: 3600})
    if (method === 'GET') return json(spotify.player ? spotify.status : 204, spotify.player, spotify.headers)
    return json(spotify.command, {})
  }
  mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000})
  const pass = async ms => {
    for (let left = ms; left >= 0; left -= 100) {
      mock.timers.tick(Math.min(100, left))
      for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve))
    }
  }
  await app.start()
  await pass(100)
  const reads = () => control.calls.filter(call => call.startsWith('GET')).length
  const sent = () => control.calls.filter(call => /player\/\w/.test(call)).map(call => call.replace('/v1/me/player', ''))
  return {...app, control, spotify, pass, reads, sent}
}
const run = (name, body) => test(name, async () => {
  try { await body() } finally { mock.timers.reset() }
})

run('shows the track and counts on between requests', async () => {
  const {store, pass, reads} = await begin()
  assert.deepEqual([store.title.get(), store.detail.get()], ['Song', 'Band'])
  await pass(3000)
  assert.match(store.time.get(), /^1:0[23] \/ 3:20$/)
  assert.ok(store.bars.get()[0].from > 0.29 && store.bars.get()[0].from < 0.32)
  assert.equal(reads(), 1)
  await pass(3000)
  assert.equal(reads(), 2)
})

run('asks for the next track as soon as one ends, without a burst', async () => {
  const {store, spotify, pass, reads} = await begin(track({progress_ms: 198_000}))
  spotify.player = track({progress_ms: 200_000})
  await pass(4000)
  assert.equal(reads(), 2)
  spotify.player = track({progress_ms: 0, item: {name: 'Next', duration_ms: 1000_000, artists: []}})
  await pass(6000)
  assert.equal(store.title.get(), 'Next')
  assert.ok(reads() <= 4, String(reads()))
})

run('pressing plays and pauses at once, and an older answer does not undo it', async () => {
  const {store, spotify, dial, pass, sent} = await begin()
  dial('press')
  assert.match(store.time.get(), /^Paused/)
  await pass(300)
  assert.deepEqual(sent(), ['PUT /pause'])
  spotify.player = track({is_playing: false})
  await pass(3000)
  assert.match(store.time.get(), /^Paused/)
  dial('press')
  dial('press')
  await pass(300)
  assert.deepEqual(sent(), ['PUT /pause', 'PUT /play', 'PUT /pause'], 'two quick presses are both sent, in order')
})

run('turning skips one track per flick, either way', async () => {
  const {store, spotify, dial, pass, sent} = await begin()
  for (let click = 0; click < 4; click++) {
    dial('next')
    await pass(100)
  }
  assert.equal(store.detail.get(), 'Next track...')
  assert.deepEqual(sent(), ['POST /next'])
  spotify.player = track({item: {name: 'Second', duration_ms: 90_000, artists: [{name: 'Duo'}]}})
  await pass(1000)
  assert.deepEqual([store.title.get(), store.detail.get()], ['Second', 'Duo'])
  dial('next')
  dial('previous')
  await pass(500)
  dial('previous')
  await pass(300)
  assert.deepEqual(sent(), ['POST /next', 'POST /next', 'POST /previous', 'POST /previous'])
})

run('refuses a skip that Spotify has turned off', async () => {
  const {store, dial, pass, sent} = await begin(track({actions: {disallows: {skipping_prev: true}}}))
  dial('previous')
  await pass(100)
  assert.equal(store.detail.get(), 'Spotify did not allow that')
  assert.deepEqual(sent(), [])
})

run('says what to do when nothing is open', async () => {
  const {store, spotify, dial, pass} = await begin(null)
  assert.deepEqual([store.title.get(), store.time.get()], ['Nothing playing', ' '])
  spotify.command = 404
  dial('press')
  await pass(300)
  assert.equal(store.detail.get(), 'Open Spotify on your phone first')
  await pass(5000)
  assert.equal(store.detail.get(), 'Start something on Spotify')
})

run('waits as long as Spotify asks, and stops at the limit until a press', async () => {
  const {store, spotify, dial, pass, reads} = await begin()
  spotify.status = 429
  spotify.headers = {'retry-after': '20'}
  await pass(5200)
  assert.equal(reads(), 2)
  await pass(18_000)
  assert.equal(reads(), 2)
  spotify.player = {error: {reason: 'QUOTA_EXCEEDED'}}
  await pass(3000)
  assert.equal(reads(), 3)
  await pass(60_000)
  assert.equal(reads(), 3)
  spotify.status = 200
  spotify.player = track()
  dial('press')
  await pass(300)
  assert.deepEqual([reads(), store.detail.get()], [4, 'Band'])
})

run('stops asking while neither screen shows', async () => {
  const {control, pass, reads} = await begin()
  control.visible = false
  await pass(30_000)
  assert.equal(reads(), 1)
  control.visible = true
  control.seen({target: 'glasses', visible: true})
  await pass(200)
  assert.equal(reads(), 2)
})

run('shows the guide until Spotify is connected', async () => {
  const {store, control, paste, login, copyRedirect, otherClient, pass} = await begin(track(), false)
  assert.deepEqual([store.guide.get(), store.title.get()], [['client'], 'Connect Spotify'])
  assert.equal(await copyRedirect(), 'Address copied.')
  assert.equal(control.clip, 'http://127.0.0.1:8888/callback')
  assert.match(await paste(), /not a Client ID/)
  control.clip = 'a'.repeat(32)
  assert.equal(await paste(), 'Client ID saved.')
  assert.deepEqual(store.guide.get(), ['login'])
  await otherClient()
  assert.deepEqual(store.guide.get(), ['client'])
  await paste()
  assert.equal(await login(), '')
  const answer = control.answer
  let token = [400, {error: 'invalid_client'}]
  control.answer = (address, init) => address.includes('/api/token') ? json(...token) : answer(address, init)
  control.clip = 'http://127.0.0.1:8888/callback?code=x&state=fromhost'
  assert.match(await paste(), /Client ID again/)
  assert.deepEqual([store.guide.get(), store.phoneStatus.get()], [['client'], 'Spotify did not accept the Client ID'])
  token = [200, {access_token: 't', expires_in: 3600, refresh_token: 'r'}]
  control.clip = 'a'.repeat(32)
  await paste()
  await login()
  control.clip = 'http://127.0.0.1:8888/callback?code=x&state=fromhost'
  assert.equal(await paste(), 'Logged in.')
  await pass(200)
  assert.deepEqual([store.guide.get(), store.title.get()], [['on'], 'Song'])
})

run('can be set up when RayNeo blocks the clipboard and the browser', async () => {
  const app = await begin(track(), false)
  const {store, control, paste} = app
  control.noClipboard = true
  assert.match(await app.copyRedirect(), /^RayNeo blocked copying\. Hold the address/)
  assert.match(await paste(), /Hold the box to paste/)
  store.typed.set('a'.repeat(32))
  assert.equal(await paste(), 'Client ID saved.')
  assert.equal(store.typed.get(), '')
  control.noBrowser = true
  assert.match(await app.login(), /Copy the login link below/)
  control.noClipboard = false
  assert.match(await app.login(), /Login link copied/)
  assert.equal(control.clip, store.link.get())
  const state = new URL(store.link.get()).searchParams.get('state')
  assert.deepEqual(store.links.get(), ['link'])
  const answer = control.answer
  control.answer = (address, init) => address.includes('/api/token')
    ? json(200, {access_token: 't', expires_in: 3600, refresh_token: 'r'}) : answer(address, init)
  store.typed.set(`http://127.0.0.1:8888/callback?code=x&state=${state}`)
  assert.equal(await paste(), 'Logged in.')
  assert.deepEqual([store.guide.get(), store.links.get()], [['on'], []])
})

run('goes back to the login steps when the login has ended', async () => {
  const {store, control, pass} = await begin()
  control.answer = address => address.includes('/api/token') ? json(200, {access_token: 't', expires_in: 3600}) : json(401, {})
  await pass(5200)
  assert.deepEqual([store.guide.get(), store.title.get(), store.phoneStatus.get()], [['login'], 'Connect Spotify', 'Log in to Spotify again'])
})

test('writes times', async () => {
  const {clock} = await load('store')
  assert.deepEqual([0, 61_000, 3_725_000].map(clock), ['0:00', '1:01', '1:02:05'])
})

test('reads the dial', async () => {
  const {readDial} = await load('dial')
  assert.deepEqual([readDial(21), readDial(22), readDial(66), readDial(0, 'ArrowLeft'), readDial(999)], ['previous', 'next', 'press', 'previous', null])
})

const withCover = (name, path = name) => track({item: {
  name, duration_ms: 200_000, artists: [],
  album: {images: [640, 300, 64].map(width => ({width, url: `https://i.scdn.co/image/${path}-${width}`}))},
}})

run('shows the cover, keeps the old one until the next is ready, and frees it', async () => {
  const app = await begin(withCover('One'))
  const {covers, images} = {covers: app.covers, images: app.shim.images}
  const asked = () => app.control.calls.filter(call => call.startsWith('COVER'))
  assert.deepEqual(asked(), ['COVER /image/One-300'], 'the smallest that is large enough')
  assert.equal(images.ops.resize.width, 176)
  const first = covers.get()[0].id
  let finish
  app.spotify.cover = () => new Promise(resolve => { finish = resolve })
  app.spotify.player = withCover('Two')
  await app.pass(5200)
  assert.deepEqual([app.store.title.get(), covers.get()[0].id], ['Two', first])
  app.spotify.player = withCover('Three')
  await app.pass(5200)
  app.spotify.cover = () => new Response('jpeg')
  finish(new Response('jpeg'))
  await app.pass(300)
  assert.deepEqual(asked().slice(1), ['COVER /image/Two-300', 'COVER /image/Three-300'])
  assert.notEqual(covers.get()[0].id, first)
  assert.deepEqual([...images.live], [covers.get()[0].id], 'only the shown cover is kept')
  app.spotify.player = null
  await app.pass(5200)
  assert.deepEqual([covers.get(), images.live.size, app.coverSpace.get()], [[], 0, false])
})

run('sends the progress bar only when it has to move differently', async () => {
  const at = (progress_ms, is_playing = true) => ({...withCover('One'), progress_ms, is_playing})
  const app = await begin(at(50_000))
  const bar = () => app.store.bars.get()[0]
  const first = bar()
  assert.deepEqual([first.from, first.ms], [0.25, 150_000])
  for (const progress of [55_000, 60_300]) {
    app.spotify.player = at(progress)
    await app.pass(5000)
  }
  assert.equal(bar().id, first.id, 'playing on sends nothing')
  app.spotify.player = at(150_000)
  await app.pass(5200)
  assert.notEqual(bar().id, first.id, 'a jump moves it')
  assert.equal(bar().from, 0.75)
  app.spotify.player = at(152_000, false)
  await app.pass(5200)
  assert.deepEqual([bar().from, bar().ms], [0.76, 0], 'stands still while paused')
  app.spotify.player = null
  await app.pass(10_200)
  assert.deepEqual(app.store.bars.get(), [])
})

run('shows a pause icon on the cover instead of the word', async () => {
  const paused = withCover('One')
  paused.is_playing = false
  const app = await begin(paused)
  assert.equal(app.store.paused.get().length, 1)
  assert.doesNotMatch(app.store.time.get(), /Paused/)
  app.spotify.player = withCover('One')
  await app.pass(10_200)
  assert.equal(app.store.paused.get().length, 0)
})

run('keeps space for a cover while it loads, so the text does not move', async () => {
  const app = await begin(null)
  assert.equal(app.coverSpace.get(), false)
  let finish
  app.spotify.cover = () => new Promise(resolve => { finish = resolve })
  app.spotify.player = withCover('One')
  await app.pass(10_200)
  assert.deepEqual([app.store.title.get(), app.coverSpace.get(), app.covers.get().length], ['One', true, 0])
  finish(new Response('jpeg'))
  await app.pass(300)
  assert.deepEqual([app.coverSpace.get(), app.covers.get().length], [true, 1])
})

run('does without a cover that does not load, after a few tries', async () => {
  const app = await begin(withCover('One'))
  app.spotify.cover = () => new Response('', {status: 500})
  app.spotify.player = withCover('Two')
  await app.pass(40_000)
  assert.deepEqual([app.covers.get(), app.coverSpace.get()], [[], false])
  assert.equal(app.control.calls.filter(call => call.includes('Two')).length, 3)
})
