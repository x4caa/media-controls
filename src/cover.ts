import {AbortSignal, fetch, imageLoader, state} from 'rapp'

export const COVER = 176
const TRIES = 3

export interface Cover {id: string}

/** Holds the current cover, or nothing. The previous one stays until the next is ready, so the text does not jump. */
export const covers = state<Cover>([])
/** Whether to keep space for a cover. True while one is still loading, so the text does not move when it arrives. */
export const coverSpace = state(false)

let wanted = ''
let shown = ''
let loading = false
let tries = 0
let release: () => void = () => {}

/** Spotify lists the widest first. The smallest one that fills the space is used, because RayNeo limits the size. */
export function pickCover(images: unknown): string {
  if (!Array.isArray(images)) return ''
  const enough = images.filter(image => Number(image?.width) >= COVER)
  const address = String((enough.at(-1) ?? images[0])?.url ?? '')
  return address.startsWith('https://i.scdn.co/') ? address : ''
}

/** Called after every answer from Spotify, so a cover that failed is tried again a few times. */
export async function showCover(address: string): Promise<void> {
  if (address !== wanted) {
    wanted = address
    tries = 0
    if (!address) {
      clear()
      coverSpace.set(false)
      return
    }
    coverSpace.set(true)
  }
  if (!address || loading || tries >= TRIES || shown === address) return
  loading = true
  tries++
  try {
    const next = await load(address)
    if (address === wanted) {
      covers.set([{id: next.id}])
      release()
      release = next.dispose
      shown = address
    } else next.dispose()
  } catch (error) {
    console.log(`cover: ${String((error as {code?: string})?.code ?? error)}`)
    if (address === wanted) {
      clear()
      if (tries >= TRIES) coverSpace.set(false)
    }
  }
  loading = false
  if (address !== wanted) void showCover(wanted)
}

function clear(): void {
  shown = ''
  if (covers.get().length) covers.set([])
  release()
  release = () => {}
}

/** Grey, because the glasses have one colour. Sized here, because the glasses refuse images that are too large. */
async function load(address: string): Promise<{id: string; dispose(): void}> {
  const response = await fetch(address, {signal: AbortSignal.timeout(10_000)})
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const original = imageLoader.registerImage(await response.bytes())
  try {
    const small = imageLoader.render({image: await original.result, ops: {
      resize: {width: COVER, height: COVER, mode: 'fit'}, grayscale: true, cornerRadius: 4, format: 'png',
    }})
    return {id: await small.result, dispose: () => small.dispose()}
  } finally {
    original.dispose()
  }
}
