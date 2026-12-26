'use strict'

const fs = require('fs')
const path = require('path')

/**
 * Minimal zero-dependency .env loader.
 * Real environment variables always win over values in the file.
 */
function loadEnv(file = path.resolve(__dirname, '..', '.env')) {
  if (!fs.existsSync(file)) return

  let content = ''
  try {
    content = fs.readFileSync(file, 'utf8')
  } catch {
    return
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (!match) continue

    const key = match[1]
    let value = match[2].trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    value = value.replace(/\\n/g, '\n')
    if (process.env[key] === undefined) process.env[key] = value
  }
}

module.exports = { loadEnv }
