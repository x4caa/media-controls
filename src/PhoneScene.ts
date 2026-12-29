import {Button, Column, ForEach, Scroll, Space, Text, TextField, UIScene, state, type Size, type State, type UI} from 'rapp'
import {describe} from './spotify'
import {GREEN, copyRedirect, login, otherClient, paste, store} from './store'

const WHITE = 0xe6e6e6
const GREY = 0xa0a0a0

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

  private readonly run = (action: () => Promise<string>): void => {
    action().then(text => this.note.set(text || ' '), error => this.note.set(`That did not work: ${describe(error)}`))
  }

  protected override buildContent(): UI {
    return Scroll({}, [
      Column({}, [
        Text({str: 'Media Controls'}).style({width: this.inner, fontSize: 26, textColor: WHITE}),
        Space(8),
        Text({str: store.phoneStatus, maxLines: 2}).style({width: this.inner, fontSize: 18, textColor: GREEN}),
        Text({str: this.note}).style({width: this.inner, fontSize: 16, textColor: WHITE}),
        Space(8),
        ForEach(store.guide, part => {
          if (part === 'client') ClientGuide(this.inner, this.run)
          else if (part === 'login') LoginGuide(this.inner, this.run)
          else Step('Turn the dial on your glasses for the previous or next track. Press it to play or pause.', this.inner)
        }, part => part),
      ]).style({width: this.width, padding: 24}),
    ]).style({width: this.width, height: this.height, background: 0x000000})
  }
}

type Run = (action: () => Promise<string>) => void

function Step(text: string, width: State<number>): UI {
  return Text({str: text}).style({width, fontSize: 17, textColor: GREY})
}

function Action(label: string, main: boolean, width: State<number>, action: () => void): UI {
  return Button({label}).design({kind: main ? 'primary' : 'secondary'}).style({width, height: 48}).onClick(action)
}

/** For copying by hand. */
function Fixed(text: State<string>, width: State<number>): UI {
  return TextField({bind: text, readOnly: true}).design({}).style({width, height: 48, fontSize: 15})
}

function PasteBox(hint: string, width: State<number>): UI {
  return TextField({bind: store.typed, placeholder: hint, maxLength: 4000, autoCorrect: false, imeAction: 'done'})
    .design({}).style({width, height: 48, fontSize: 15})
}

function ClientGuide(width: State<number>, run: Run): UI {
  return Column({}, [
    Step('1. Open developer.spotify.com/dashboard in your browser and create an app. Any name works. Pick Web API, and use this as its redirect URI:', width),
    Space(8),
    Fixed(store.redirect, width),
    Space(8),
    Action('Copy address', true, width, () => run(copyRedirect)),
    Space(20),
    Step('2. Copy the Client ID it shows, then come back.', width),
    Space(8),
    PasteBox('Client ID', width),
    Space(8),
    Action('Paste Client ID', true, width, () => run(paste)),
  ])
}

function LoginGuide(width: State<number>, run: Run): UI {
  return Column({}, [
    Step('3. Get the login link, paste it into your browser and agree. The page after that will not open, which is normal. Copy its whole address.', width),
    Space(8),
    Action('Get login link', true, width, () => run(login)),
    ForEach(store.links, () => {
      Space(8)
      Fixed(store.link, width)
    }, link => link),
    Space(20),
    Step('4. Come back and paste that address.', width),
    Space(8),
    PasteBox('Address', width),
    Space(8),
    Action('Paste address', true, width, () => run(paste)),
    Space(20),
    Action('Use another Client ID', false, width, () => run(otherClient)),
  ])
}
