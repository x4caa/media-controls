import {State, appContext, clipboard, state} from 'rapp'
import {REDIRECT, Spotify, SpotifyError, type Command, type Playing, type Problem} from './spotify'

const POLL_MS = 5000
const IDLE_MS = 10_000
/** Spotify can still answer with the old track right after a command, so it is asked twice. */
const AFTER_COMMAND_MS = [800, 2500]
const AFTER_TRACK_MS = 700
const NOTICE_MS = 4000

@State
export class Icon { playing = false }

const spotify = new Spotify()

export const store = {
  title: state('Media Controls'),
  detail: state(' '),
  time: state(' '),
  /** How much of the track has played, 0 to 1. */
  done: state(0),
  icon: state(new Icon()),
  previousShade: state(1),
  nextShade: state(1),
  phoneStatus: state('Starting...'),
  phoneHelp: state(' '),
}

const PROBLEMS: Record<Problem, string> = {
  setup: 'Spotify did not accept the Client ID',
  login: 'Log in on your phone',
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
    put(store.title, trouble === 'setup' ? PROBLEMS.setup : 'Log in on your phone')
    put(store.detail, 'Open Media Controls there')
  } else if (now) {
    put(store.title, now.title || ' ')
    put(store.detail, notice || problem || now.artist || ' ')
  } else {
    put(store.title, problem || 'Nothing playing')
    put(store.detail, notice || (problem ? ' ' : 'Start something on Spotify'))
  }
  put(store.time, now ? now.duration ? `${clock(at)} / ${clock(now.duration)}` : clock(at) : ' ')
  put(store.done, now?.duration ? at / now.duration : 0)
  put(store.previousShade, now && !now.canPrevious ? 0.2 : 1)
  put(store.nextShade, now && !now.canNext ? 0.2 : 1)
  const playing = now?.playing ?? false
  if (store.icon.get().playing !== playing) store.icon.update(icon => { icon.playing = playing })

  if (!spotify.clientId || trouble === 'setup') {
    put(store.phoneStatus, trouble === 'setup' ? PROBLEMS.setup : 'Step 1 of 2: connect to Spotify')
    put(store.phoneHelp, 'Open developer.spotify.com/dashboard and create an app. For its redirect address, use the button below. '
      + 'Then copy its Client ID, come back and tap Paste.')
  } else if (!spotify.loggedIn) {
    put(store.phoneStatus, 'Step 2 of 2: log in')
    put(store.phoneHelp, 'Tap Log in and agree. The browser then shows a page that cannot open, which is expected. '
      + 'Copy the whole address of that page, come back and tap Paste.')
  } else {
    put(store.phoneStatus, problem || (now ? `${now.playing ? 'Playing' : 'Paused'}: ${now.title}` : 'Connected. Nothing playing.'))
    put(store.phoneHelp, 'On the glasses, turn the dial to choose previous, play or next, and press it.')
  }
}

function say(text: string): void {
  notice = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    notice = ''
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
  if (problem.kind === 'login') now = null
  return problem.kind
}

async function poll(): Promise<void> {
  if (reading || !ready() || !watched() || trouble === 'quota' || trouble === 'setup') return
  if (Date.now() < waitUntil) return plan(0)
  reading = true
  const before = commands
  try {
    const next = await spotify.player()
    // An answer from before a command would undo what the command already shows.
    if (before === commands && !waiting) {
      now = next
      readAt = Date.now()
      trouble = null
    }
  } catch (error) {
    trouble = failed(error)
  }
  reading = false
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

export type Button = 'previous' | 'toggle' | 'next'

/** Shows play or pause at once. Commands go out one after another, because Spotify does not keep their order. */
export function press(button: Button): void {
  if (!ready()) return
  if (trouble === 'quota') {
    trouble = null
    show()
    return plan(0)
  }
  if (Date.now() < waitUntil) return say(PROBLEMS.wait)
  if (now && (button === 'next' && !now.canNext || button === 'previous' && !now.canPrevious)) return say(PROBLEMS.refused)
  const command: Command = button === 'toggle' ? now?.playing ? 'pause' : 'play' : button
  if (button === 'toggle' && now) {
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

export async function login(): Promise<string> {
  if (!spotify.clientId) return 'Paste the Client ID first.'
  return await spotify.startLogin() === 'opened' ? '' : 'The browser could not be opened. The link is copied, so paste it into your browser.'
}

export async function paste(): Promise<string> {
  try {
    const kind = await spotify.paste(await clipboard.read() ?? '')
    if (kind === 'client' || kind === 'login') {
      trouble = null
      plan(0)
    }
    show()
    return {
      client: 'Client ID saved. Now tap Log in.', login: 'Logged in.', declined: 'Spotify says the login was declined.',
      old: 'That address is from an older login. Tap Log in and try again.',
      unknown: 'That is not a Client ID or the address of the page after logging in.',
    }[kind]
  } catch (error) {
    if (!(error instanceof SpotifyError)) return `Could not read the clipboard: ${String((error as {code?: string})?.code ?? error)}`
    if (error.kind === 'setup') trouble = 'setup'
    show()
    return `${PROBLEMS[error.kind]}.`
  }
}

export async function copyRedirect(): Promise<string> {
  await clipboard.write(REDIRECT)
  return `Copied ${REDIRECT}`
}

export async function start(): Promise<void> {
  await spotify.load()
  show()
  setInterval(tick, 1000)
  appContext.onSceneVisibilityChanged(({visible}) => { if (visible) plan(0) })
  plan(0)
}
