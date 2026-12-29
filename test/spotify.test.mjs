import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import {json, load} from './load.mjs'

const CLIENT = 'a'.repeat(32)
const kind = expected => error => error.kind === expected

async function fresh(loggedIn = true) {
  const {Spotify, parsePlayer, REDIRECT, shim} = await load('spotify')
  if (loggedIn) {
    await shim.storage.set('client', CLIENT)
    await shim.storage.set('refresh', 'r1')
  }
  const spotify = new Spotify()
  await spotify.load()
  return {spotify, parsePlayer, REDIRECT, shim, control: shim.control}
}

test('logs in by pasting the Client ID and then the address', async () => {
  const {spotify, control, shim, REDIRECT} = await fresh(false)
  assert.equal(await spotify.paste(` ${CLIENT}\n`), 'client')
  assert.equal(await spotify.startLogin(), 'opened')
  const asked = new URL(control.opened).searchParams
  assert.equal(asked.get('redirect_uri'), REDIRECT)
  assert.equal(await spotify.paste('hello'), 'unknown')
  assert.equal(await spotify.paste(`${REDIRECT}?code=x&state=other`), 'old')
  assert.equal(await spotify.paste(`${REDIRECT}?error=access_denied&state=fromhost`), 'declined')
  control.answer = (address, {body}) => {
    const sent = new URLSearchParams(body)
    assert.equal(address, 'https://accounts.spotify.com/api/token')
    assert.equal(createHash('sha256').update(sent.get('code_verifier')).digest('base64url'), asked.get('code_challenge'))
    assert.deepEqual([sent.get('code'), sent.get('client_id'), sent.get('redirect_uri')], ['A+b/c', CLIENT, REDIRECT])
    return json(200, {access_token: 't', expires_in: 3600, refresh_token: 'r1'})
  }
  // Chrome can leave http:// out of what it copies. A new object stands for Android having closed the app meanwhile.
  const later = new spotify.constructor()
  await later.load()
  assert.equal(await later.paste('127.0.0.1:8888/callback?code=A%2Bb%2Fc&state=fromhost'), 'login')
  assert.ok(later.loggedIn)
  assert.equal(await shim.storage.get('refresh'), 'r1')
})

test('copies the login link when the browser cannot be opened', async () => {
  const {spotify, control} = await fresh()
  control.noBrowser = true
  assert.equal(await spotify.startLogin(), 'copied')
  const state = new URL(control.clip).searchParams.get('state')
  control.answer = () => json(200, {access_token: 't', expires_in: 3600, refresh_token: 'r2'})
  assert.equal(await spotify.paste(`http://127.0.0.1:8888/callback?code=x&state=${state}`), 'login')
})

test('refreshes once for several requests and keeps the replaced token', async () => {
  const {spotify, control, shim} = await fresh()
  control.answer = address => address.includes('/api/token')
    ? json(200, {access_token: 't', expires_in: 3600, refresh_token: 'r2'}) : json(204)
  await Promise.all([spotify.player(), spotify.player(), spotify.command('next')])
  assert.equal(control.calls.filter(call => call === 'POST /api/token').length, 1)
  assert.ok(control.calls.includes('POST /v1/me/player/next'))
  assert.equal(await shim.storage.get('refresh'), 'r2')
})

test('sorts out what went wrong', async () => {
  const {spotify, control} = await fresh()
  let status = 200, body = {}, headers = {}
  control.answer = address => address.includes('/api/token') ? json(200, {access_token: 't', expires_in: 3600}) : json(status, body, headers)
  for (const [code, expected] of [[403, 'refused'], [404, 'no-device'], [502, 'offline']]) {
    status = code
    await assert.rejects(spotify.command('pause'), kind(expected))
  }
  status = 429
  headers = {'retry-after': '7'}
  await assert.rejects(spotify.player(), error => error.kind === 'wait' && error.waitMs === 7000)
  body = {error: {reason: 'QUOTA_EXCEEDED'}}
  await assert.rejects(spotify.player(), kind('quota'))
  status = 401
  await assert.rejects(spotify.player(), kind('login'))
  assert.equal(spotify.loggedIn, false)
})

test('only a rejected login is forgotten', async () => {
  const {spotify, control, shim} = await fresh()
  await assert.rejects(spotify.player(), kind('offline'))
  control.answer = () => { throw new Error('no network') }
  await assert.rejects(spotify.player(), kind('offline'))
  control.answer = () => json(400, {error: 'invalid_client'})
  await assert.rejects(spotify.player(), kind('setup'))
  control.answer = () => json(400, {error: 'something_new'})
  await assert.rejects(spotify.player(), kind('refused'))
  assert.equal(await shim.storage.get('refresh'), 'r1')
  control.answer = () => json(400, {error: 'invalid_grant'})
  await assert.rejects(spotify.player(), kind('login'))
  assert.equal(await shim.storage.get('refresh'), null)
})

test('reads tracks, podcasts, adverts and nothing', async () => {
  const {parsePlayer} = await fresh()
  assert.deepEqual(parsePlayer({
    is_playing: true, progress_ms: 5, currently_playing_type: 'track', actions: {disallows: {skipping_prev: true}},
    item: {name: 'Song', duration_ms: 100, artists: [{name: 'A'}, {name: 'B'}]},
  }), {title: 'Song', artist: 'A, B', playing: true, progress: 5, duration: 100, canNext: true, canPrevious: false, cover: ''})
  assert.equal(parsePlayer({item: {name: 'Talk', show: {name: 'Pod'}}}).artist, 'Pod')
  assert.equal(parsePlayer({item: null, currently_playing_type: 'ad', is_playing: true}).title, 'Advertisement')
  assert.equal(parsePlayer({item: null, currently_playing_type: 'unknown'}), null)
})
