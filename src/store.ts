import {appContext, clipboard, state} from 'rapp'
import {coverSpace, showCover} from './cover'
import type {DialMove} from './dial'
import {REDIRECT, Spotify, SpotifyError, describe, type Command, type Playing, type Problem} from './spotify'

const POLL_MS = 5000
const IDLE_MS = 10_000
/** Spotify can still answer with the old track right after a command, so it is asked twice. */
const AFTER_COMMAND_MS = [800, 2500]
const AFTER_TRACK_MS = 700
const NOTICE_MS = 4000
/** One flick of the dial clicks several times. Clicks this close together, in one direction, skip one track. */
const FLICK_MS = 400
export const GREEN = 0x44ff66
/** Answers from Spotify arrive with varying delay. Smaller differences than this are not worth moving the bar for. */
const BAR_DRIFT_MS = 1500

const spotify = new Spotify()

export {coverSpace, covers} from './cover'
export type Guide = 'client' | 'login' | 'on'

/** The filled part of the progress bar: where it starts, 0 to 1, and how long it takes to fill. 0 ms stands still. */
export interface Bar {id: string; from: number; ms: number}

export const store = {
  title: state('Media Controls'),
  detail: state(' '),
  time: state(' '),
  /** One item while the pause icon should be on the cover. */
  paused: state<{id: string}>([]),
  /** One item while a track shows. It is replaced only when the bar has to move differently, not as time passes. */
  bars: state<Bar>([]),
  phoneStatus: state('Starting...'),
  /** The setup steps to show, or 'on' once Spotify is connected. */
  guide: state<Guide>(['client']),
  /** For the user to copy by hand, because RayNeo can refuse to use the clipboard. */
  redirect: state(REDIRECT),
  link: state(''),
  links: state<string>([]),
  /** What the user pasted into the box. The clipboard is read only when it is empty. */
  typed: state(''),
}

const PROBLEMS: Record<Problem, string> = {
  setup: 'Spotify did not accept the Client ID',
  login: 'Log in to Spotify again',
  offline: 'Cannot reach Spotify',
  wait: 'Spotify asked to slow down',
  quota: 'Spotify limit reached. Press to retry',
  refused: 'Spotify did not allow that',
  'no-device': 'Open Spotify on your phone first',
}

let now: Playing | null = null
let readAt = 0
let trouble: Problem | null = null
let notice = ''
/** The notice says that a skip is under way, so it goes once the new track shows. */
let skipping = false
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let pollTimer: ReturnType<typeof setTimeout> | undefined
let pollAt = 0
let waitUntil = 0
let reading = false
let commands = 0
let waiting = 0
let queue: Promise<void> = Promise.resolve()
/** The track whose end has already been checked, so a late answer does not cause a burst of requests. */
let endedAt = 0

export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`
}

const watched = () => appContext.isSceneVisible('glasses') || appContext.isSceneVisible('phone')
const ready = () => spotify.clientId !== '' && spotify.loggedIn

function put<T extends string | number>(target: {get(): T; set(value: T): void}, value: T): void {
  if (target.get() !== value) target.set(value)
}

function position(): number {
  if (!now) return 0
  const at = now.progress + (now.playing ? Date.now() - readAt : 0)
  return now.duration ? Math.min(at, now.duration) : at
}

function show(): void {
  const at = position()
  const problem = trouble ? PROBLEMS[trouble] : ''
  // The glasses treat an empty text as missing, so a space stands for nothing.
  if (!ready()) {
    put(store.title, 'Connect Spotify')
    put(store.detail, '1. Open Media Controls on your phone\n2. Follow the steps there')
  } else if (now) {
    put(store.title, now.title || ' ')
    put(store.detail, notice || problem || now.artist || ' ')
  } else {
    put(store.title, problem || 'Nothing playing')
    put(store.detail, notice || (problem ? ' ' : 'Start something on Spotify'))
  }
  const time = now?.duration ? `${clock(at)} / ${clock(now.duration)}` : clock(at)
  // Without a cover there is nothing to put the icon on, so the word is used instead.
  const icon = !!now && !now.playing && coverSpace.get()
  if (icon !== store.paused.get().length > 0) store.paused.set(icon ? [{id: 'paused'}] : [])
  put(store.time, now ? now.playing || icon ? time : `Paused  ${time}` : ' ')
  showBar(at)

  const guide: Guide = !spotify.clientId ? 'client' : !spotify.loggedIn ? 'login' : 'on'
  if (store.guide.get()[0] !== guide) store.guide.set([guide])
  put(store.phoneStatus, guide !== 'on' ? problem || 'Connect Spotify'
    : problem || (now ? `${now.playing ? 'Playing' : 'Paused'}: ${now.title}` : 'Connected. Nothing playing.'))
}

/** What the bar on the glasses is doing now, or null to send it again. */
let bar: {duration: number; at: number; since: number; playing: boolean} | null = null
let barId = 0

/** The glasses move the bar by themselves, so this sends it only after a new track, a pause or a jump. */
function showBar(at: number): void {
  if (!now?.duration) {
    bar = null
    if (store.bars.get().length) store.bars.set([])
    return
  }
  const {duration, playing} = now
  const shown = bar ? Math.min(duration, bar.at + (bar.playing ? Date.now() - bar.since : 0)) : 0
  if (bar && bar.duration === duration && bar.playing === playing && Math.abs(shown - at) < BAR_DRIFT_MS) return
  bar = {duration, at, since: Date.now(), playing}
  store.bars.set([{id: String(++barId), from: at / duration, ms: playing ? Math.round(duration - at) : 0}])
}

function hush(): void {
  clearTimeout(noticeTimer)
  notice = ''
  skipping = false
}

function say(text: string): void {
  hush()
  notice = text
  noticeTimer = setTimeout(() => {
    hush()
    show()
  }, NOTICE_MS)
  show()
}

/** Asks Spotify again after a while. An earlier request that is already planned stays. */
function plan(ms: number): void {
  const at = Math.max(Date.now() + ms, waitUntil)
  if (pollTimer !== undefined && pollAt <= at) return
  clearTimeout(pollTimer)
  pollAt = at
  pollTimer = setTimeout(() => {
    pollTimer = undefined
    void poll()
  }, at - Date.now())
}

function failed(error: unknown): Problem {
  const problem = error instanceof SpotifyError ? error : new SpotifyError('offline')
  if (problem.kind === 'wait') waitUntil = Date.now() + problem.waitMs
  if (problem.kind === 'login' || problem.kind === 'setup') now = null
  return problem.kind
}

async function poll(): Promise<void> {
  if (reading || !ready() || !watched() || trouble === 'quota') return
  if (Date.now() < waitUntil) return plan(0)
  reading = true
  const before = commands
  try {
    const next = await spotify.player()
    // An answer from before a command would undo what the command already shows.
    if (before === commands && !waiting) {
      if (skipping && next?.title !== now?.title) hush()
      now = next
      readAt = Date.now()
      trouble = null
    }
  } catch (error) {
    trouble = failed(error)
    if (trouble === 'setup') await spotify.forgetClient()
  }
  reading = false
  // First, because the pause icon depends on whether there is a cover.
  void showCover(now?.cover ?? '')
  show()
  plan(now?.playing ? POLL_MS : IDLE_MS)
}

function tick(): void {
  if (!now?.playing || !watched()) return
  show()
  const end = readAt + now.duration - now.progress
  if (now.duration && Date.now() >= end && Math.abs(end - endedAt) > 3000) {
    endedAt = end
    plan(AFTER_TRACK_MS)
  }
}

let lastTurn: DialMove = 'press'
let lastTurnAt = 0

/** Shows play or pause at once. Commands go out one after another, because Spotify does not keep their order. */
export function dial(move: DialMove): void {
  if (move !== 'press') {
    const same = move === lastTurn && Date.now() - lastTurnAt < FLICK_MS
    lastTurn = move
    lastTurnAt = Date.now()
    if (same) return
  }
  if (!ready()) return
  if (trouble === 'quota') {
    trouble = null
    show()
    return plan(0)
  }
  if (Date.now() < waitUntil) return say(PROBLEMS.wait)
  if (now && (move === 'next' && !now.canNext || move === 'previous' && !now.canPrevious)) return say(PROBLEMS.refused)
  const command: Command = move === 'press' ? now?.playing ? 'pause' : 'play' : move
  if (move !== 'press') {
    say(move === 'next' ? 'Next track...' : 'Previous track...')
    skipping = true
  } else if (now) {
    now = {...now, progress: position(), playing: !now.playing}
    readAt = Date.now()
  }
  commands++
  waiting++
  show()
  queue = queue.then(async () => {
    try {
      await spotify.command(command)
    } catch (error) {
      say(PROBLEMS[failed(error)])
    }
    commands++
    waiting--
    AFTER_COMMAND_MS.forEach(ms => setTimeout(() => plan(0), ms))
  })
}

/** Shown so that the number can be read off the glasses and added to dial.ts. */
export function unknownKey(code: number, key = ''): void {
  if (ready()) say(`Unknown dial key ${code} ${key}`.trim())
}

export async function login(): Promise<string> {
  const link = await spotify.startLogin()
  store.link.set(link)
  store.links.set(link ? ['link'] : [])
  if (!link) return ''
  return await copy(link) ? 'Login link copied. Paste it into your browser.' : 'Copy the login link below into your browser.'
}

async function copy(text: string): Promise<boolean> {
  try {
    await clipboard.write(text)
    return true
  } catch (error) {
    console.log(`clipboard write: ${describe(error)}`)
    return false
  }
}

export async function paste(): Promise<string> {
  let text = store.typed.get()
  if (!text.trim()) {
    try {
      text = await clipboard.read() ?? ''
    } catch (error) {
      console.log(`clipboard read: ${describe(error)}`)
      return 'RayNeo blocked reading the clipboard. Hold the box to paste there, then tap the button again.'
    }
  }
  try {
    const kind = await spotify.paste(text)
    if (kind === 'client' || kind === 'login') {
      trouble = null
      store.typed.set('')
      store.links.set([])
      plan(0)
    }
    show()
    return {
      client: 'Client ID saved.', login: 'Logged in.', declined: 'Spotify says the login was declined.',
      old: 'That address is from an older login. Tap Log in and try again.',
      unknown: 'That is not a Client ID or the address of the page after logging in.',
    }[kind]
  } catch (error) {
    if (!(error instanceof SpotifyError)) throw error
    if (error.kind === 'setup') {
      await spotify.forgetClient()
      trouble = 'setup'
      store.typed.set('')
      show()
      return 'Copy the Client ID again, then paste it.'
    }
    return `${PROBLEMS[error.kind]}. Try again.`
  }
}

export async function copyRedirect(): Promise<string> {
  return await copy(REDIRECT) ? 'Address copied.' : 'RayNeo blocked copying. Hold the address in the box to copy it, or type it.'
}

export async function otherClient(): Promise<string> {
  await spotify.forgetClient()
  store.typed.set('')
  store.links.set([])
  now = null
  void showCover('')
  trouble = null
  show()
  return ''
}

export async function start(): Promise<void> {
  await spotify.load()
  show()
  setInterval(tick, 1000)
  appContext.onSceneVisibilityChanged(({visible}) => {
    if (!visible) return
    // Animations stand still while the screen is hidden, so the bar has fallen behind.
    bar = null
    show()
    plan(0)
  })
  plan(0)
}
