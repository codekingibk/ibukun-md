'use strict'
const fs = require('fs')
const { readJson } = require('./store')

const FLAGS = ['owner', 'admin', 'group', 'premium', 'botAdmin']

class CommandCatalog {
  constructor({ catalogPath }) {
    this.catalogPath = catalogPath
    this.cache = null
    this.mtimeMs = 0
  }

  load() {
    try {
      const stat = fs.statSync(this.catalogPath)
      if (this.cache && stat.mtimeMs === this.mtimeMs) return this.cache
      const data = readJson(this.catalogPath, null)
      if (!data || !Array.isArray(data.commands)) {
        this.cache = { generatedAt: null, total: 0, categories: [], commands: [] }
      } else {
        this.cache = data
      }
      this.mtimeMs = stat.mtimeMs
    } catch {
      this.cache = { generatedAt: null, total: 0, categories: [], commands: [] }
    }
    return this.cache
  }

  meta() {
    const data = this.load()
    const counts = {}
    for (const cmd of data.commands) counts[cmd.category] = (counts[cmd.category] || 0) + 1
    const categories = (data.categories || [])
      .map((c) => (typeof c === 'string' ? { key: c } : c))
      .filter((c) => c && c.key)
      .map((c) => ({ ...c, category: c.key, count: counts[c.key] || 0 }))
    return {
      generatedAt: data.generatedAt || null,
      total: data.commands.length,
      categories,
      flags: FLAGS,
    }
  }

  search({ q = '', category = '', flag = '', page = 1, limit = 60 } = {}) {
    const data = this.load()
    const query = String(q || '').trim().toLowerCase()
    const cat = String(category || '').trim()
    const fl = String(flag || '').trim()
    const lim = Math.max(1, Math.min(200, Number(limit) || 60))
    const pg = Math.max(1, Number(page) || 1)
    let list = data.commands
    if (cat) list = list.filter((c) => c.category === cat)
    if (fl && FLAGS.includes(fl)) list = list.filter((c) => (c.flags || []).includes(fl))
    if (query) {
      const terms = query.split(/\s+/).filter(Boolean)
      list = list.filter((c) => {
        const hay = `${c.name} ${c.category} ${c.categoryTitle || ''} ${(c.flags || []).join(' ')}`.toLowerCase()
        return terms.every((t) => hay.includes(t))
      })
    }
    const total = list.length
    const totalPages = Math.max(1, Math.ceil(total / lim))
    const safePage = Math.min(pg, totalPages)
    const start = (safePage - 1) * lim
    return {
      total,
      page: safePage,
      limit: lim,
      totalPages,
      commands: list.slice(start, start + lim),
      catalogGeneratedAt: data.generatedAt || null,
    }
  }
}

module.exports = { CommandCatalog, FLAGS }
