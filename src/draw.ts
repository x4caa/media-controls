import {PathBuilder, type Canvas} from 'rapp'

export const GREEN = 0x44ff66
type Rect = {x: number; y: number; width: number; height: number}

const line = {color: GREEN, style: 'stroke', strokeWidth: 3, strokeCap: 'round', strokeJoin: 'round'} as const

/** Outlines only, because the display should light up as little as possible. Each icon is 24 px, in the middle. */
export function drawIcon(canvas: Canvas, rect: Rect, icon: 'previous' | 'play' | 'pause' | 'next'): void {
  const x = rect.x + rect.width / 2
  const y = rect.y + rect.height / 2
  if (icon === 'pause') {
    canvas.drawLine(line, x - 6, y - 11, x - 6, y + 11)
    canvas.drawLine(line, x + 6, y - 11, x + 6, y + 11)
    return
  }
  const way = icon === 'previous' ? -1 : 1
  const back = icon === 'play' ? 8 : 10
  const tip = icon === 'play' ? 11 : 6
  canvas.drawPath(line, new PathBuilder()
    .moveTo(x - way * back, y - 11).lineTo(x + way * tip, y).lineTo(x - way * back, y + 11).close().build())
  if (icon !== 'play') canvas.drawLine(line, x + way * 11, y - 11, x + way * 11, y + 11)
}
