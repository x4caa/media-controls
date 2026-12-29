import {appContext} from 'rapp'
import {GlassesScene} from './GlassesScene'
import {PhoneScene} from './PhoneScene'
import {start} from './store'

export async function main(_argv: string[]) {
  await start()
  await appContext.runScene(PhoneScene, {on: 'phone'})
  // Right after a live update the glasses can still be closing the old screen, so the first try can fail.
  for (let tries = 1; ; tries++) {
    try {
      await appContext.runScene(GlassesScene, {on: 'glasses'})
      return
    } catch (error) {
      if (tries === 5) throw error
      await new Promise<void>(resolve => setTimeout(resolve, 1000))
    }
  }
}
