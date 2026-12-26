#!/usr/bin/env node
'use strict'
/**
 * Builds dashboard/data/commands.json from the live handler in Ibukun.js
 * and the category map in lib/listmenu.js.
 *
 * Uses @babel/parser + @babel/traverse when available (devDependencies) for an
 * exact AST walk of `switch (command)`. Falls back to a line based scan.
 *
 * Usage: node scripts/generate-command-catalog.js
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const HANDLER = path.join(ROOT, 'Ibukun.js')
const LISTMENU = path.join(ROOT, 'lib', 'listmenu.js')
const OUT = path.join(ROOT, 'dashboard', 'data', 'commands.json')

function detectFlags(body) {
  const flags = []
  if (/\bisIbukunOwner\b|\bisOwner\b|\bisOwn\b/.test(body)) flags.push('owner')
  if (/\bisAdmins\b|\bisAdmin\b/.test(body)) flags.push('admin')
  if (/\bm\.isGroup\b/.test(body)) flags.push('group')
  if (/\bisPrem\b|\bisPremium\b/.test(body)) flags.push('premium')
  if (/\bisBotAdmins\b|\bisBotAdmin\b/.test(body)) flags.push('botAdmin')
  return flags
}

function extractWithAst(src) {
  let parser, traverse
  try {
    parser = require('@babel/parser')
    traverse = require('@babel/traverse').default || require('@babel/traverse')
  } catch {
    return null
  }
  let ast
  try {
    ast = parser.parse(src, {
      sourceType: 'unambiguous',
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      allowSuperOutsideMethod: true,
      errorRecovery: false,
      plugins: [
        'classProperties', 'classPrivateProperties', 'classPrivateMethods', 'dynamicImport',
        'optionalChaining', 'nullishCoalescingOperator', 'numericSeparator', 'logicalAssignment',
        'objectRestSpread', 'asyncGenerators', 'bigInt', 'topLevelAwait', 'optionalCatchBinding',
      ],
    })
  } catch (err) {
    console.warn('AST parse failed, falling back to line scan:', err.message)
    return null
  }
  let target = null
  traverse(ast, {
    SwitchStatement(p) {
      const d = p.node.discriminant
      if (!target && d && d.type === 'Identifier' && d.name === 'command') target = p.node
    },
  })
  if (!target) return null

  const cases = target.cases
  const records = []
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]
    if (!c.test || c.test.type !== 'StringLiteral') continue
    let bodyCase = c
    if (!c.consequent || c.consequent.length === 0) {
      for (let j = i + 1; j < cases.length; j++) {
        if (cases[j].consequent && cases[j].consequent.length) { bodyCase = cases[j]; break }
      }
    }
    const body = src.slice(bodyCase.start, bodyCase.end)
    records.push({ name: c.test.value, flags: detectFlags(body) })
  }
  return records
}

function extractWithLines(src) {
  const lines = src.split(/\r?\n/)
  const caseRe = /^\s*case\s+(['"])([A-Za-z0-9_-]+)\1\s*:/
  const records = []
  let pending = null
  let body = []
  let collecting = false
  const flush = () => {
    if (!pending || !collecting) { pending = null; body = []; collecting = false; return }
    const flags = detectFlags(body.join('\n'))
    for (const name of pending) records.push({ name, flags })
    pending = null
    body = []
    collecting = false
  }
  for (const line of lines) {
    const allOnLine = [...line.matchAll(/case\s+(['"])([A-Za-z0-9_-]+)\1\s*:/g)].map((m) => m[2])
    if (allOnLine.length && /^\s*case\b/.test(line)) {
      flush()
      pending = allOnLine
      continue
    }
    if (/^\s*default\s*:/.test(line)) { flush(); continue }
    if (!pending) continue
    if (!collecting) {
      if (!line.trim() || line.trim().startsWith('//')) continue
      if (/^\s*break\b/.test(line)) { flush(); continue }
      collecting = true
    }
    body.push(line)
  }
  flush()
  return records
}

function main() {
  if (!fs.existsSync(HANDLER)) {
    console.error('Ibukun.js not found at', HANDLER)
    process.exit(1)
  }
  const handlerSrc = fs.readFileSync(HANDLER, 'utf8')
  let records = extractWithAst(handlerSrc)
  let method = 'ast'
  if (!records) {
    records = extractWithLines(handlerSrc)
    method = 'lines'
  }

  let menu = { MENUS: {}, TITLES: {}, CATEGORY_ORDER: [] }
  try {
    menu = require(LISTMENU)
  } catch (err) {
    console.warn('Could not load lib/listmenu.js:', err.message)
  }

  const cmdCategory = new Map()
  for (const [key, cmds] of Object.entries(menu.MENUS || {})) {
    for (const c of cmds || []) if (!cmdCategory.has(c)) cmdCategory.set(c, key)
  }

  const seen = new Map()
  for (const rec of records) {
    if (seen.has(rec.name)) {
      const existing = seen.get(rec.name)
      for (const f of rec.flags) if (!existing.flags.includes(f)) existing.flags.push(f)
      continue
    }
    seen.set(rec.name, { name: rec.name, category: cmdCategory.get(rec.name) || 'othermenu', flags: [...rec.flags] })
  }

  const commands = [...seen.values()]
    .map((c) => {
      const meta = (menu.TITLES && menu.TITLES[c.category]) || { title: c.category === 'othermenu' ? 'OTHER TOOLS' : c.category, emoji: '•' }
      return {
        name: c.name,
        category: c.category,
        categoryTitle: meta.title,
        emoji: meta.emoji,
        flags: c.flags,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  const order = menu.CATEGORY_ORDER && menu.CATEGORY_ORDER.length ? [...menu.CATEGORY_ORDER] : [...new Set(commands.map((c) => c.category))]
  if (!order.includes('othermenu')) order.push('othermenu')
  const categories = order
    .map((key) => {
      const meta = (menu.TITLES && menu.TITLES[key]) || { title: key === 'othermenu' ? 'OTHER TOOLS' : key, emoji: '•' }
      return { key, title: meta.title, emoji: meta.emoji }
    })
    .filter((c) => commands.some((cmd) => cmd.category === c.key))
  for (const cmd of commands) {
    if (!categories.find((c) => c.key === cmd.category)) {
      categories.push({ key: cmd.category, title: cmd.categoryTitle, emoji: cmd.emoji })
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'Ibukun.js',
    generatedWith: method,
    total: commands.length,
    categories,
    commands,
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2) + '\n')
  const counts = {}
  for (const c of commands) counts[c.category] = (counts[c.category] || 0) + 1
  console.log(`Catalog written: ${path.relative(ROOT, OUT)} (${method})`)
  console.log(`Commands: ${commands.length} across ${categories.length} categories`)
  console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k}: ${v}`).join('\n'))
  const flagCounts = {}
  for (const c of commands) for (const f of c.flags) flagCounts[f] = (flagCounts[f] || 0) + 1
  console.log('Flags:', flagCounts)
}

main()
