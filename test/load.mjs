import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'

const here = import.meta.dirname

/** Loads src/<name>.ts with its own copy of the stand-in runtime. */
export async function load(name) {
  const out = mkdtempSync(path.join(tmpdir(), 'media-test-'))
  const outfile = path.join(out, `${name}.mjs`)
  await build({
    stdin: {contents: `export * from './src/${name}.ts'; export * as shim from 'rapp'`, resolveDir: path.join(here, '..')},
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'error', alias: {rapp: path.join(here, 'rapp-shim.mjs')},
  })
  try {
    return await import(pathToFileURL(outfile))
  } finally {
    rmSync(out, {recursive: true, force: true})
  }
}

export const json = (status, body, headers) => new Response(status === 204 ? null : JSON.stringify(body), {status, headers})
