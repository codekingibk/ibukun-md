// Vendors React Bits components (JS + CSS variants) from the official registry.
// Source: https://reactbits.dev — registry entries: https://reactbits.dev/r/<Name>-JS-CSS.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(here, 'src', 'reactbits')

// Only the components the control room actually renders.
export const COMPONENTS = [
  'Aurora',
  'Silk',
  'Particles',
  'SplitText',
  'ShinyText',
  'GradientText',
  'CountUp',
  'BlurText',
  'SpotlightCard',
  'StarBorder',
  'SpecularButton',
  'AnimatedContent',
  'FadeContent',
]

export async function vendor({ names = COMPONENTS } = {}) {
  fs.mkdirSync(outDir, { recursive: true })
  const manifest = []
  for (const name of names) {
    const url = `https://reactbits.dev/r/${name}-JS-CSS.json`
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
    const item = await res.json()
    const dir = path.join(outDir, name)
    fs.mkdirSync(dir, { recursive: true })
    for (const file of item.files || []) {
      const base = path.basename(file.path)
      const target = path.join(dir, base)
      const rel = file.path.replace(/\\/g, '/')
      let content = String(file.content ?? '')
      // Flatten nested paths (e.g. SplitText/SplitText.jsx) to the component folder.
      content = content.replace(/from ['"]\.\/SplitText\/SplitText\.css['"]/g, "from './SplitText.css'")
      fs.writeFileSync(target, content, 'utf8')
      manifest.push({ component: name, path: rel, file: path.relative(here, target).replace(/\\/g, '/') })
    }
    console.log(`vendor ${name}: ${(item.files || []).map((f) => f.path).join(', ')}`)
  }
  fs.writeFileSync(
    path.join(outDir, 'SOURCES.json'),
    JSON.stringify({ source: 'https://reactbits.dev', registry: 'https://reactbits.dev/r/<Name>-JS-CSS.json', retrievedAt: new Date().toISOString(), files: manifest }, null, 2),
    'utf8'
  )
  return manifest
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  vendor().catch((err) => { console.error(err); process.exit(1) })
}
