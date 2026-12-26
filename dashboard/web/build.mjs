// Builds the IBUKUN MD control room UI into dashboard/public.
// Usage: node dashboard/web/build.mjs [--watch]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const publicDir = path.join(root, 'dashboard', 'public')
const watch = process.argv.includes('--watch')

fs.mkdirSync(publicDir, { recursive: true })

// Keep the legacy stylesheet path valid for tooling/tests, pointing at the built bundle.
fs.copyFileSync(path.join(here, 'index.html'), path.join(publicDir, 'index.html'))
fs.copyFileSync(path.join(here, 'favicon.svg'), path.join(publicDir, 'favicon.svg'))
fs.copyFileSync(path.join(here, 'ibukun-md-logo.jpg'), path.join(publicDir, 'ibukun-md-logo.jpg'))

const options = {
  absWorkingDir: here,
  entryPoints: ['src/main.jsx'],
  outdir: publicDir,
  entryNames: 'app',
  assetNames: 'fonts/[name]',
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  jsx: 'automatic',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
  loader: {
    '.woff2': 'file',
    '.woff': 'file',
    '.svg': 'dataurl',
  },
  define: {
    'process.env.NODE_ENV': watch ? '"development"' : '"production"',
  },
}

if (watch) {
  const ctx = await esbuild.context(options)
  await ctx.watch()
  console.log('Watching dashboard/web/src …')
} else {
  const started = Date.now()
  await esbuild.build(options)
  // The bundler emits app.css next to app.js. Keep a styles.css alias so any
  // external reference to the historical filename resolves to the same bundle.
  const cssPath = path.join(publicDir, 'app.css')
  if (fs.existsSync(cssPath)) {
    fs.copyFileSync(cssPath, path.join(publicDir, 'styles.css'))
  }
  const size = (f) => `${(fs.statSync(path.join(publicDir, f)).size / 1024).toFixed(1)} KB`
  console.log(`Built control room UI in ${Date.now() - started}ms — app.js ${size('app.js')}, app.css ${size('app.css')}`)
}
