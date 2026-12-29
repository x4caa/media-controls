import {Button, Column, Space, Text, UIScene, state, type Size, type UI} from 'rapp'
import {GREEN} from './draw'
import {copyRedirect, login, paste, store} from './store'

export class PhoneScene extends UIScene {
  private readonly width = state(360)
  private readonly height = state(640)
  private readonly inner = state(312)
  private readonly note = state(' ')

  protected override onResize(size: Size): void {
    super.onResize(size)
    this.width.set(size.width)
    this.height.set(size.height)
    this.inner.set(Math.max(120, size.width - 48))
  }

  private run(action: () => Promise<string>): void {
    action().then(text => this.note.set(text || ' '), error => this.note.set(`That did not work: ${String(error?.code ?? error)}`))
  }

  protected override buildContent(): UI {
    return Column({}, [
      Text({str: 'Media Controls'}).style({width: this.inner, fontSize: 26, textColor: 0xe6e6e6}),
      Space(8),
      Text({str: store.phoneStatus, maxLines: 2}).style({width: this.inner, fontSize: 18, textColor: GREEN}),
      Space(12),
      Text({str: store.phoneHelp}).style({width: this.inner, fontSize: 16, textColor: 0xa0a0a0}),
      Space(20),
      Button({label: 'Paste'}).design({kind: 'primary'}).style({width: this.inner, height: 48}).onClick(() => this.run(paste)),
      Space(12),
      Button({label: 'Log in'}).design({kind: 'secondary'}).style({width: this.inner, height: 48}).onClick(() => this.run(login)),
      Space(12),
      Button({label: 'Copy redirect address'}).design({kind: 'secondary'}).style({width: this.inner, height: 48})
        .onClick(() => this.run(copyRedirect)),
      Space(16),
      Text({str: this.note}).style({width: this.inner, fontSize: 16, textColor: 0xe6e6e6}),
    ]).style({width: this.width, height: this.height, padding: 24, background: 0x000000})
  }
}
