import {Column, KeyEvent, Space, Stack, Text, UIScene, state, type InputEvent, type Size, type UI} from 'rapp'
import {readDial} from './dial'
import {GREEN, dial, store, unknownKey} from './store'

/** Laid out for the 540 x 220 display, keeping 16 px clear at the sides and 8 px at the top and bottom. */
export class GlassesScene extends UIScene {
  private readonly width = state(540)
  private readonly height = state(220)
  private readonly inner = state(508)
  /** Never 0, because a node without a width closed the app on real glasses in Better Navigation. */
  private readonly bar = state(1)
  private stop = () => {}

  protected override onCreate(): void {
    this.stop = store.done.subscribe(() => this.measure())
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
    const bar = Math.max(1, Math.round(this.inner.get() * store.done.get()))
    if (bar !== this.bar.get()) this.bar.set(bar)
  }

  protected override onInputEvent(event: InputEvent): void {
    if (!(event instanceof KeyEvent) || event.repeat) return
    const move = readDial(event.code, event.key)
    if (move) dial(move)
    else unknownKey(event.code, event.key)
  }

  protected override buildContent(): UI {
    return Column({}, [
      Text({str: store.title, maxLines: 2, gravity: 'bottomStart'}).style({width: this.inner, height: 72, fontSize: 28, textColor: GREEN}),
      Text({str: store.detail, maxLines: 2}).style({width: this.inner, height: 64, fontSize: 24, textColor: GREEN}),
      Space(8),
      Text({str: store.time, maxLines: 1}).style({width: this.inner, height: 32, fontSize: 20, textColor: GREEN, opacity: 0.4}),
      Space(12),
      Stack({gravity: 'centerStart'}, [
        Stack({}).style({width: this.inner, height: 2, background: GREEN, opacity: 0.4}),
        Stack({}).style({width: this.bar, height: 6, background: GREEN}),
      ]).style({width: this.inner, height: 6}),
    ])
      .style({width: this.width, height: this.height, padding: {left: 16, right: 16, top: 8, bottom: 8}, background: 0x000000})
      .onDispose(() => this.stop())
  }
}
