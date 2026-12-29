import {AbortSignal, Buffer, clipboard, crypto, externalLinks, fetch, storage, url} from 'rapp'
import {pickCover} from './cover'

/** Nothing listens here. The browser fails to open it, and its address bar then holds the login code to paste. */
export const REDIRECT = 'http://127.0.0.1:8888/callback'
const SCOPES = 'user-read-playback-state user-modify-playback-state'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const TIMEOUT_MS = 10_000

/** setup: the Client ID is wrong. wait: too many requests. quota: stop asking until the user tries again. */
export type Problem = 'setup' | 'login' | 'offline' | 'wait' | 'quota' | 'refused' | 'no-device'

export class SpotifyError extends Error {
  readonly kind: Problem
  readonly waitMs: number
  constructor(kind: Problem, waitMs = 0) {
    super(kind)
    this.kind = kind
    this.waitMs = waitMs
  }
}

export interface Playing {
  title: string
  artist: string
  playing: boolean
  progress: number
  /** 0 when unknown, as during advertisements. */
  duration: number
  canNext: boolean
  canPrevious: boolean
  /** Address of the cover, or empty. */
  cover: string
}

export type Command = 'play' | 'pause' | 'next' | 'previous'
export type Pasted = 'client' | 'login' | 'declined' | 'old' | 'unknown'

interface Pending {verifier: string; state: string}

const form = (fields: Record<string, string>) =>
  Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')

const names = (list: unknown): string =>
  Array.isArray(list) ? list.map(one => String(one?.name ?? '')).filter(Boolean).join(', ') : ''

export function parsePlayer(body: any): Playing | null {
  const item = body?.item
  const ad = body?.currently_playing_type === 'ad'
  if (!item && !ad) return null
  const disallows = body.actions?.disallows ?? {}
  return {
    title: ad ? 'Advertisement' : String(item.name ?? ''),
    artist: ad ? '' : names(item.artists) || String(item.show?.name ?? ''),
    playing: body.is_playing === true,
    progress: Number(body.progress_ms) || 0,
    duration: Number(item?.duration_ms) || 0,
    canNext: disallows.skipping_next !== true,
    canPrevious: disallows.skipping_prev !== true,
    cover: ad ? '' : pickCover(item.album?.images ?? item.images ?? item.show?.images),
  }
}

/** One Spotify login. Uses PKCE, so there is no secret to keep in the app. */
export class Spotify {
  clientId = ''
  loggedIn = false
  private refreshToken = ''
  private access = ''
  private accessUntil = 0
  private refreshing: Promise<string> | null = null
  private cancelLogin: () => void = () => {}

  async load(): Promise<void> {
    this.clientId = await storage.get<string>('client') ?? ''
    this.refreshToken = await storage.get<string>('refresh') ?? ''
    this.loggedIn = this.refreshToken !== ''
  }

  /** The page where the user makes a Client ID. Returns false when the browser could not be opened. */
  async openDashboard(): Promise<boolean> {
    try {
      const request = await externalLinks.begin({
        launchUrl: 'https://developer.spotify.com/dashboard', provider: 'spotify', purpose: 'spotify.dashboard',
      })
      request.result.catch(() => {})
      await request.cancel().catch(() => {}) // Nothing comes back from this page.
      return true
    } catch {
      return false
    }
  }

  async forgetClient(): Promise<void> {
    this.clientId = ''
    await storage.remove('client')
    await this.forget()
  }

  /** Opens the login page. Returns 'copied' when only a link on the clipboard was possible. */
  async startLogin(): Promise<'opened' | 'copied'> {
    this.cancelLogin()
    const verifier = crypto.randomBytes(48).toString('base64url')
    const challenge = crypto.createHash('sha256').update(verifier).digest() as Buffer
    const launchUrl = `https://accounts.spotify.com/authorize?${form({
      client_id: this.clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES,
      code_challenge_method: 'S256', code_challenge: Buffer.from(challenge).toString('base64url'),
    })}`
    // Saved first, because Android may close the app while the browser is open.
    const save = (state: string) => storage.set('pending', {verifier, state})
    await save('')
    try {
      const request = await externalLinks.begin({launchUrl, provider: 'spotify', purpose: 'spotify.connect'})
      this.cancelLogin = () => void request.cancel().catch(() => {})
      request.result.catch(() => {}) // The code is pasted instead, so this one always runs out.
      await save(new url.URL(request.launchUrl).searchParams.get('state') ?? '')
      return 'opened'
    } catch {
      const state = crypto.randomBytes(16).toString('base64url')
      await save(state)
      await clipboard.write(`${launchUrl}&state=${state}`)
      return 'copied'
    }
  }

  /** Accepts either thing the setup asks for: the Client ID, or the address of the page after logging in. */
  async paste(text: string): Promise<Pasted> {
    const value = text.trim()
    if (/^[0-9a-f]{32}$/i.test(value)) {
      if (value !== this.clientId) await this.forget()
      this.clientId = value
      await storage.set('client', value)
      return 'client'
    }
    const query = new url.URLSearchParams(value.slice(value.indexOf('?') + 1).split('#')[0])
    if (query.get('error')) return 'declined'
    const code = query.get('code')
    if (!code) return 'unknown'
    const pending = await storage.get('pending') as unknown as Pending | null
    if (!pending || (pending.state && pending.state !== query.get('state'))) return 'old'
    try {
      await this.token({grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: pending.verifier})
    } catch (error) {
      if (error instanceof SpotifyError && error.kind === 'login') return 'old'
      throw error
    }
    await storage.remove('pending')
    this.cancelLogin()
    return 'login'
  }

  async player(): Promise<Playing | null> {
    const response = await this.call('GET', '?additional_types=track,episode')
    return response.status === 204 ? null : parsePlayer(await read(response))
  }

  async command(command: Command): Promise<void> {
    await this.call(command === 'play' || command === 'pause' ? 'PUT' : 'POST', `/${command}`)
  }

  private async call(method: string, path: string, again = true): Promise<Response> {
    const token = this.access && Date.now() < this.accessUntil ? this.access : await this.refresh()
    const response = await send(`https://api.spotify.com/v1/me/player${path}`, {
      method, headers: {authorization: `Bearer ${token}`},
    })
    if (response.ok) return response
    if (response.status === 401) {
      if (this.access === token) this.access = ''
      if (again) return this.call(method, path, false)
      await this.forget()
      throw new SpotifyError('login')
    }
    if (response.status === 403) throw new SpotifyError('refused')
    if (response.status === 404) throw new SpotifyError('no-device')
    throw await busy(response)
  }

  /** Spotify can replace the refresh token each time, so two refreshes must never run at once. */
  private refresh(): Promise<string> {
    if (!this.refreshToken) return Promise.reject(new SpotifyError('login'))
    this.refreshing ??= this.token({grant_type: 'refresh_token', refresh_token: this.refreshToken})
      .finally(() => { this.refreshing = null })
    return this.refreshing
  }

  private async token(fields: Record<string, string>): Promise<string> {
    const response = await send(TOKEN_URL, {
      method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: form({...fields, client_id: this.clientId}),
    })
    if (response.status === 400 || response.status === 401) {
      const {error} = await read(response)
      if (error === 'invalid_client') throw new SpotifyError('setup')
      if (error !== 'invalid_grant') throw new SpotifyError('refused')
      if (fields.grant_type === 'refresh_token') await this.forget()
      throw new SpotifyError('login')
    }
    if (!response.ok) throw await busy(response)
    const body = await read(response) as {access_token: string; expires_in: number; refresh_token?: string}
    if (body.refresh_token) {
      this.refreshToken = body.refresh_token
      await storage.set('refresh', body.refresh_token)
    }
    this.loggedIn = true
    this.access = body.access_token
    this.accessUntil = Date.now() + (body.expires_in - 60) * 1000
    return this.access
  }

  private async forget(): Promise<void> {
    this.loggedIn = false
    this.refreshToken = this.access = ''
    await storage.remove('refresh')
  }
}

async function send(address: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(address, {...init, signal: AbortSignal.timeout(TIMEOUT_MS)})
  } catch {
    throw new SpotifyError('offline')
  }
}

/** A reply that is cut off or is not from Spotify, such as a Wi-Fi sign-in page, counts as being offline. */
async function read(response: Response): Promise<any> {
  try {
    return JSON.parse(await response.text())
  } catch {
    throw new SpotifyError('offline')
  }
}

async function busy(response: Response): Promise<SpotifyError> {
  if (response.status !== 429) return new SpotifyError('offline')
  const body = await response.text().catch(() => '')
  if (body.includes('QUOTA_EXCEEDED')) return new SpotifyError('quota')
  return new SpotifyError('wait', (Number(response.headers.get('retry-after')) || 30) * 1000)
}
