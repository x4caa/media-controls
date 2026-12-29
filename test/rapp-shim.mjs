// Stands in for the RayNeo runtime so app code can run in Node. It cannot show what the real runtime permits.
import nodeCrypto from 'node:crypto'
import nodeUrl from 'node:url'
export {Buffer} from 'node:buffer'
export const crypto = nodeCrypto
export const url = nodeUrl
export const AbortSignal = globalThis.AbortSignal
export const control = {answer: () => { throw new Error('offline') }, calls: [], noBrowser: false, noClipboard: false, opened: '', clip: '', visible: true, seen: () => {}}
export const fetch = async (address, init) => {
  control.calls.push(`${init?.method ?? 'COVER'} ${address.replace(/^https:\/\/[^/]+/, '')}`)
  return control.answer(address, init)
}
export const saved = new Map()
export const storage = {
  get: async key => saved.has(key) ? JSON.parse(saved.get(key)) : null,
  set: async (key, value) => void saved.set(key, JSON.stringify(value)), remove: async key => void saved.delete(key),
}
const allowed = () => { if (control.noClipboard) throw Object.assign(new Error('refused'), {code: -1}) }
export const clipboard = {read: async () => { allowed(); return control.clip }, write: async text => { allowed(); control.clip = text }}
export const externalLinks = {begin: async ({launchUrl}) => {
  if (control.noBrowser) throw new Error('UNSUPPORTED')
  control.opened = `${launchUrl}&state=fromhost`
  return {launchUrl: control.opened, result: Promise.reject(new Error('expired')), cancel: async () => {}}
}}
export const images = {live: new Set(), made: 0, ops: null}
const image = value => {
  const id = `memory:${++images.made}`
  images.live.add(id)
  return {result: Promise.resolve(id), dispose: () => images.live.delete(id), value}
}
export const imageLoader = {registerImage: image, render: ({image: from, ops}) => {
  if (!images.live.has(from)) throw new Error('released too early')
  images.ops = ops
  return image()
}}
export const appContext = {
  isSceneVisible: () => control.visible,
  onSceneVisibilityChanged: listener => { control.seen = listener; return () => {} },
}
export const State = type => type
export const state = value => {
  const listeners = new Set()
  return {
    get: () => value, set: next => { value = next; listeners.forEach(listener => listener(next)) },
    update: change => { change(value); listeners.forEach(listener => listener(value)) },
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
  }
}
