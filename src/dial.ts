export type DialMove = 'previous' | 'next' | 'press'

/** RayNeo names left, right and press but not their numbers, so both name and number are read. The numbers are guesses. */
export function readDial(code: number, key?: string): DialMove | null {
  const name = (key ?? '').toLowerCase()
  if (/left|prev/.test(name) || code === 21 || code === 37) return 'previous'
  if (/right|next/.test(name) || code === 22 || code === 39) return 'next'
  if (/enter|ok|select|center/.test(name) || code === 23 || code === 66 || code === 13) return 'press'
  return null
}
