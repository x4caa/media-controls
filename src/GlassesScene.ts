import {Column, Custom, ForEach, KeyEvent, Row, Space, Stack, Text, UIScene, state, type Canvas, type InputEvent, type Size, type UI} from 'rapp'
import {COVER, coverSpace, covers} from './cover'
import {readDial} from './dial'
import {GREEN, dial, store, unknownKey} from './store'

const GAP = 16
/** Dimmed to save battery, because only lit pixels give off light on these glasses. */
const COVER_OPACITY = 0.5
const PAUSED_OPACITY = 0.2

/** Bright bars on a black disc. Black is unlit, so the bars stand out on any cover. */
function drawPause(canvas: Canvas): void {
  const middle = COVER / 2
  canvas.drawCircle({color: 0xff000000, style: 'fill'}, middle, middle, 52)
  for (const x of [middle - 16, middle + 16]) {
    canvas.drawLine({color: 0xff000000 + GREEN, style: 'stroke', strokeWidth: 16, strokeCap: 'round'}, x, middle - 22, x, middle + 22)
  }
}

/** Laid out for the 540 x 220 display, keeping 16 px clear at the sides and 8 px at the top and bottom. */
export class GlassesScene extends UIScene {
  private readonly width = state(540)
  private readonly height = state(220)
  private readonly inner = state(508)
  private readonly text = state(507)
  /** Width of the cover and the gap after it. Never 0, because a node without a width closed the app on real glasses
   *  in Better Navigation. */
  private readonly art = state(1)
  private readonly coverOpacity = state(COVER_OPACITY)
  private readonly stop: Array<() => void> = []

  protected override onCreate(): void {
    this.stop.push(coverSpace.subscribe(() => this.measure()),
      store.paused.subscribe(() => this.measure()))
    this.measure()
  }

  protected override onResize(size: Size): void {
    super.onResize(size)
    this.width.set(Math.max(1, size.width))
    this.height.set(Math.max(1, size.height))
    this.inner.set(Math.max(1, size.width - 32))
    this.measure()
  }

  private measure(): void {
    const opacity = store.paused.get().length ? PAUSED_OPACITY : COVER_OPACITY
    if (opacity !== this.coverOpacity.get()) this.coverOpacity.set(opacity)
    const art = coverSpace.get() ? COVER + GAP : 1
    if (art !== this.art.get()) this.art.set(art)
    const text = Math.max(1, this.inner.get() - art)
    if (text !== this.text.get()) this.text.set(text)
  }

  protected override onInputEvent(event: InputEvent): void {
    if (!(event instanceof KeyEvent)) return
    console.log(`dial: key ${event.code} ${event.key ?? ''}${event.repeat ? ' repeat' : ''}`)
    if (event.repeat) return
    const move = readDial(event.code, event.key)
    if (move) dial(move)
    else unknownKey(event.code, event.key)
  }

  protected override buildContent(): UI {
    return Column({}, [
      Row({}, [
        Stack({gravity: 'centerStart'}, [
          ForEach(covers, cover => {
            // Drawn, because AsyncImage closes the app on real glasses with "Invalid resource reference".
            Custom({draw: ({canvas}) => { canvas.drawImage(cover.id, 0, 0, COVER, COVER) }}).style({width: COVER, height: COVER, opacity: this.coverOpacity})
          }, cover => cover.id),
          ForEach(store.paused, () => {
            Custom({draw: ({canvas}) => drawPause(canvas)}).style({width: COVER, height: COVER})
          }, item => item.id),
        ]).style({width: this.art, height: COVER}),
        Column({}, [
          Text({str: store.title, maxLines: 2, gravity: 'bottomStart'}).style({width: this.text, height: 72, fontSize: 28, textColor: GREEN}),
          Text({str: store.detail, maxLines: 2}).style({width: this.text, height: 64, fontSize: 24, textColor: GREEN}),
          Space(8),
          Text({str: store.time, maxLines: 1}).style({width: this.text, height: 32, fontSize: 20, textColor: GREEN, opacity: 0.4}),
        ]).style({width: this.text, height: COVER}),
      ]).style({width: this.inner, height: COVER}),
      Space(12),
      Stack({gravity: 'centerStart'}, [
        Stack({}).style({width: this.inner, height: 2, background: GREEN, opacity: 0.4}),
        ForEach(store.bars, bar => {
          // Full width, and slid in from the left. The parent cuts off what sticks out.
          const width = this.inner.get()
          const from = (bar.from - 1) * width
          const fill = Stack({}).style({width, height: 6, background: GREEN, translateX: from})
          if (bar.ms > 0) fill.animate({translateX: {from, to: 0}}, {duration: bar.ms})
        }, bar => bar.id),
      ]).style({width: this.inner, height: 6}),
    ])
      .style({width: this.width, height: this.height, padding: {left: 16, right: 16, top: 8, bottom: 8}, background: 0x000000})
      .onDispose(() => this.stop.forEach(stop => stop()))
  }
}
