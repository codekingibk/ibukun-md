'use strict'
const fs = require('fs')
const { readJson, writeJsonAtomic } = require('./store')
const { ROOT } = require('./paths')

const DEFAULTS = {
  botName: 'IBUKUN MD',
  prefix: '.',
  ownerName: 'Ibukun',
  ownerNumber: '',
  botNumber: '',
  description: 'Advanced multi-device WhatsApp assistant with a modern web control room.',
  website: '',
  supportGroup: '',
  whatsappChannel: '',
  channelJid: '',
  channelName: '',
  thumbnail: '',
  thumbnailvid: '',
  music: '',
  welcomeBg: '',
  goodbyeBg: '',
  stickerPack: 'IBUKUN MD',
  stickerAuthor: 'Crafted by Ibukun',
  scriptUrl: '',
  timezone: 'Africa/Lagos',
  publicMode: true,
  autoTyping: false,
  autoRecord: false,
  autoRead: false,
  autoReact: true,
  autoReactStatus: false,
  autoBlockCalls: false,
  channelSecurity: false,
  dashboard: {
    autoRestart: true,
    logRetention: 1200,
  },
}

const BOOLEAN_KEYS = ['publicMode', 'autoTyping', 'autoRecord', 'autoRead', 'autoReact', 'autoReactStatus', 'autoBlockCalls', 'channelSecurity']
const STRING_LIMITS = {
  botName: 40, prefix: 3, ownerName: 40, description: 200, website: 300, supportGroup: 300,
  whatsappChannel: 300, channelJid: 120, channelName: 60, thumbnail: 500, thumbnailvid: 500,
  music: 500, welcomeBg: 500, goodbyeBg: 500, stickerPack: 40, stickerAuthor: 40, scriptUrl: 300,
  timezone: 64,
}
const URL_KEYS = new Set(['website', 'supportGroup', 'whatsappChannel', 'scriptUrl'])
const MEDIA_KEYS = new Set(['thumbnail', 'thumbnailvid', 'music', 'welcomeBg', 'goodbyeBg'])

function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date())
    return true
  } catch { return false }
}

function isHttpUrl(value) {
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch { return false }
}

function normalizePhoneList(raw) {
  if (Array.isArray(raw)) raw = raw.join(',')
  if (typeof raw !== 'string') return { error: 'Owner number must be digits (comma-separated for multiple)' }
  if (!raw.trim()) return { value: '' }
  const parts = []
  for (const segment of raw.split(/[,;]+/)) {
    const trimmed = segment.trim()
    if (!trimmed) continue
    const words = trimmed.split(/\s+/).filter(Boolean)
    const eachValid = words.length > 1 && words.every((w) => {
      const d = w.replace(/[^0-9]/g, '')
      return d.length >= 8 && d.length <= 16
    })
    if (eachValid) {
      for (const w of words) parts.push(w.replace(/[^0-9]/g, ''))
    } else {
      parts.push(trimmed.replace(/[^0-9]/g, ''))
    }
  }
  const nonEmpty = parts.filter(Boolean)
  if (!nonEmpty.length) return { error: 'Owner number must be digits (comma-separated for multiple)' }
  for (const p of nonEmpty) {
    if (p.length < 8 || p.length > 16) return { error: `Invalid phone number "${p}" (use 8-16 digits with country code)` }
  }
  return { value: [...new Set(nonEmpty)].join(',') }
}

function validateSinglePhone(raw) {
  const value = String(raw ?? '').replace(/[^0-9]/g, '')
  if (!value) return { value: '' }
  if (value.length < 8 || value.length > 16) return { error: 'Phone number must be 8-16 digits with country code' }
  return { value }
}

class ConfigService {
  constructor({ configPath }) {
    this.configPath = configPath
  }

  readRaw() {
    const data = readJson(this.configPath, {})
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  }

  get() {
    const raw = this.readRaw()
    const merged = { ...DEFAULTS, ...raw, dashboard: { ...DEFAULTS.dashboard, ...(raw.dashboard && typeof raw.dashboard === 'object' ? raw.dashboard : {}) } }
    return merged
  }

  validatePatch(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { ok: false, errors: { _: 'Request body must be a JSON object' }, value: {} }
    }
    const errors = {}
    const out = {}
    for (const [key, val] of Object.entries(patch)) {
      if (key === 'dashboard') {
        if (!val || typeof val !== 'object' || Array.isArray(val)) { errors.dashboard = 'Must be an object'; continue }
        const dash = {}
        for (const [dk, dv] of Object.entries(val)) {
          if (dk === 'autoRestart') {
            if (typeof dv !== 'boolean') errors['dashboard.autoRestart'] = 'Must be true or false'
            else dash.autoRestart = dv
          } else if (dk === 'logRetention') {
            const n = Number(dv)
            if (!Number.isInteger(n) || n < 100 || n > 5000) errors['dashboard.logRetention'] = 'Must be an integer between 100 and 5000'
            else dash.logRetention = n
          } else {
            errors[`dashboard.${dk}`] = 'Unknown dashboard setting'
          }
        }
        if (Object.keys(dash).length) out.dashboard = dash
        continue
      }
      if (BOOLEAN_KEYS.includes(key)) {
        if (typeof val !== 'boolean') errors[key] = 'Must be true or false'
        else out[key] = val
        continue
      }
      if (key === 'ownerNumber') {
        const res = normalizePhoneList(val)
        if (res.error) errors.ownerNumber = res.error
        else out.ownerNumber = res.value
        continue
      }
      if (key === 'botNumber') {
        const res = validateSinglePhone(val)
        if (res.error) errors.botNumber = res.error
        else out.botNumber = res.value
        continue
      }
      if (key in STRING_LIMITS) {
        if (typeof val !== 'string') { errors[key] = 'Must be text'; continue }
        let s = val.trim()
        if (s.length > STRING_LIMITS[key]) { errors[key] = `Maximum ${STRING_LIMITS[key]} characters`; continue }
        if (key === 'botName' && !s) { errors[key] = 'Bot name is required'; continue }
        if (key === 'ownerName' && !s) { errors[key] = 'Owner name is required'; continue }
        if (key === 'prefix' && (!s || /\s/.test(s) || s.length > 3)) { errors[key] = 'Prefix must be 1-3 non-space characters'; continue }
        if (key === 'prefix' && s.startsWith('/')) { errors[key] = 'Prefix cannot start with "/"'; continue }
        if (key === 'timezone' && !isValidTimezone(s)) { errors[key] = 'Unknown IANA timezone (e.g. Africa/Lagos, Asia/Jakarta, UTC)'; continue }
        if (URL_KEYS.has(key) && s && !isHttpUrl(s)) { errors[key] = 'Must be an http(s) URL'; continue }
        if (MEDIA_KEYS.has(key) && s && !isHttpUrl(s) && !/^[A-Za-z0-9_./-]+$/.test(s)) { errors[key] = 'Must be an http(s) URL or a local file path'; continue }
        if (key === 'channelJid' && s && !/^[0-9]+@newsletter$/.test(s)) { errors[key] = 'Channel JID must look like 120363...@newsletter'; continue }
        out[key] = s
        continue
      }
      errors[key] = 'Unknown setting'
    }
    return { ok: Object.keys(errors).length === 0, errors, value: out }
  }

  update(patch) {
    const res = this.validatePatch(patch)
    if (!res.ok) return res
    const current = this.get()
    const next = { ...current, ...res.value }
    if (res.value.dashboard) next.dashboard = { ...current.dashboard, ...res.value.dashboard }
    // Preserve any extra unknown keys already present in the file (e.g. spotify_backup_token written by bot)
    const raw = this.readRaw()
    const merged = { ...raw, ...next, dashboard: next.dashboard }
    writeJsonAtomic(this.configPath, merged)
    return { ok: true, errors: {}, config: next }
  }
}

const ENV_INTEGRATIONS = [
  { key: 'OWNER_NUMBER', label: 'Owner number(s)', group: 'Core', hint: 'Primary owner WhatsApp number(s), comma separated' },
  { key: 'DEFAULT_COUNTRY_CODE', label: 'Default country code', group: 'Core', hint: 'Used to expand local numbers starting with 0' },
  { key: 'GEMINI_API_KEY', label: 'Google Gemini API key', group: 'AI', hint: 'Powers Gemini based AI features' },
  { key: 'OPENAI_API_KEY', label: 'OpenAI API key', group: 'AI', hint: 'Optional GPT fallback provider' },
  { key: 'TERMAI_API_KEY', label: 'TermAI key', group: 'AI', hint: 'Optional third-party AI proxy key' },
  { key: 'QWEN_ACCOUNTS', label: 'Qwen accounts JSON', group: 'AI', hint: 'JSON array of {email,password} for Qwen chat features' },
  { key: 'STABILITY_API_KEY', label: 'Stability AI key', group: 'AI', hint: 'Image-to-image generation' },
  { key: 'FIREWORKS_API_KEY', label: 'Fireworks AI key', group: 'AI', hint: 'FLUX image generation and video workflows' },
  { key: 'HF_API_KEY', label: 'Hugging Face token', group: 'AI', hint: 'Hugging Face spaces and image/video models' },
  { key: 'TENOR_API_KEY', label: 'Tenor API key', group: 'Media', hint: 'Emoji mixing / GIF search' },
  { key: 'YOUTUBE_API_KEY', label: 'YouTube API key', group: 'Media', hint: 'Optional override for YouTube lookups' },
  { key: 'SOUNDCLOUD_CLIENT_ID', label: 'SoundCloud client ID', group: 'Media', hint: 'SoundCloud search and downloads' },
  { key: 'YTDL_HASH_SECRET', label: 'ytb.rip hash secret', group: 'Media', hint: 'Signed requests for the ytb.rip resolver' },
  { key: 'UPSCALER_SETTINGS', label: 'Upscaler settings token', group: 'Media', hint: 'aienhancer.ai image upscaler' },
  { key: 'YONZ_API_KEY', label: 'Yonz API key', group: 'Media', hint: 'Lyrics / media features' },
  { key: 'VENICE_API_KEY', label: 'Venice API key', group: 'AI', hint: 'Venice image generation' },
  { key: 'VIRTUSIM_API_KEY', label: 'VirtuSim key', group: 'Integrations', hint: 'Virtual number features' },
  { key: 'OTP_API_KEY', label: 'OTP service key', group: 'Integrations', hint: 'OTP lookup features' },
  { key: 'OTP_API_URL', label: 'OTP service URL', group: 'Integrations', hint: 'Base URL for the OTP lookup service' },
  { key: 'SPOTIFY_CLIENT_ID', label: 'Spotify client ID', group: 'Integrations', hint: 'Spotify downloads' },
  { key: 'SPOTIFY_CLIENT_SECRET', label: 'Spotify client secret', group: 'Integrations', hint: 'Spotify downloads' },
  { key: 'SPOTIFY_BACKUP_TOKEN', label: 'Spotify backup token', group: 'Integrations', hint: 'Fallback Spotify token for playback' },
  { key: 'SPOTIFY_SCRAPE_CLIENT_ID', label: 'Spotify scraper client ID', group: 'Integrations', hint: 'Secondary Spotify app for scrape lookups' },
  { key: 'SPOTIFY_SCRAPE_CLIENT_SECRET', label: 'Spotify scraper client secret', group: 'Integrations', hint: 'Secondary Spotify app for scrape lookups' },
  { key: 'SPOTIFY_PLAY_CLIENT_ID', label: 'Spotify playback client ID', group: 'Integrations', hint: 'Spotify app for play/search helpers' },
  { key: 'SPOTIFY_PLAY_CLIENT_SECRET', label: 'Spotify playback client secret', group: 'Integrations', hint: 'Spotify app for play/search helpers' },
  { key: 'TELEGRAM_BOT_TOKEN', label: 'Telegram bot token', group: 'Integrations', hint: 'Telegram bridge / notifications' },
  { key: 'TELEGRAM_STICKER_BOT_TOKEN', label: 'Telegram sticker bot token', group: 'Integrations', hint: 'Telegram sticker pack downloader' },
  { key: 'REACTCH_API_KEYS', label: 'Reactch API keys', group: 'Integrations', hint: 'Comma-separated keys for Reactch tools' },
  { key: 'FIREBASE_API_KEY', label: 'Firebase API key', group: 'Integrations', hint: 'AI Studio helper requests' },
  { key: 'FIREBASE_OTP_API_KEY', label: 'Firebase OTP API key', group: 'Integrations', hint: 'OTP helper requests' },
  { key: 'XRIZAL_API_KEY', label: 'Xrizal API key', group: 'Integrations', hint: 'xrizal.my.id NSFW checker' },
  { key: 'DIGITALOCEAN_TOKEN', label: 'DigitalOcean token', group: 'Integrations', hint: 'Optional DigitalOcean provisioning' },
  { key: 'INSTAGRAM_COOKIE', label: 'Instagram scraper cookie', group: 'Scraper sessions', hint: 'Session cookie for profile/stalk lookup' },
  { key: 'SPOTIFY_SCRAPE_COOKIE', label: 'Spotify scrape cookie', group: 'Scraper sessions', hint: 'Browser session cookie for Spotify web scraping' },
  { key: 'SPOTIFY_SCRAPE_XSRF', label: 'Spotify scrape XSRF token', group: 'Scraper sessions', hint: 'XSRF token paired with the Spotify scrape cookie' },
  { key: 'FACEBOOK_COOKIE', label: 'Facebook cookie', group: 'Scraper sessions', hint: 'Session cookie for Facebook download lookups' },
  { key: 'PANEL_DOMAIN', label: 'Panel domain', group: 'Pterodactyl', hint: 'Panel provisioning API domain' },
  { key: 'PANEL_API_KEY', label: 'Panel application API key', group: 'Pterodactyl', hint: 'Server provisioning' },
  { key: 'PANEL_CLIENT_API_KEY', label: 'Panel client API key', group: 'Pterodactyl', hint: 'Server management' },
  { key: 'PANEL_THEME_INSTALLER_TOKEN', label: 'Panel theme installer token', group: 'Pterodactyl', hint: 'Required by owner theme-installer commands' },
  { key: 'CHANNEL_SECURITY_ENABLED', label: 'Channel security gate', group: 'Security', hint: 'Require users to follow configured WhatsApp channels' },
  { key: 'CHANNEL_1_JID', label: 'Channel 1 JID', group: 'Security', hint: 'First required WhatsApp channel' },
  { key: 'CHANNEL_2_JID', label: 'Channel 2 JID', group: 'Security', hint: 'Second required WhatsApp channel' },
  { key: 'DASHBOARD_API_TOKEN', label: 'Dashboard API token', group: 'Dashboard', hint: 'Optional bearer token for external dashboard API access' },
  { key: 'IBUKUN_MOCK_BOT', label: 'Mock bot mode', group: 'Dashboard', hint: 'Run the dashboard against a simulated bot (demo/testing only)' },
  { key: 'CLOUDFLARE_DNS_PROFILES', label: 'Cloudflare DNS profiles JSON', group: 'Integrations', hint: 'Single-line JSON map of zone/token/tld per DNS command (d1-d46, domain20)' },
  { key: 'SUPABASE_PUBLISHABLE_KEY', label: 'Supabase publishable key', group: 'Integrations', hint: 'Reaction-bypass username registration RPC' },
  { key: 'ANZZ_API_KEY', label: 'Anzz API key', group: 'Integrations', hint: 'Reaction handshake and react endpoint' },
  { key: 'FURINACHAN_API_KEY', label: 'Furinachan OCR key', group: 'AI', hint: 'Image OCR command' },
  { key: 'LOLHUMAN_API_KEY', label: 'Lolhuman API key', group: 'Integrations', hint: 'Quran audio and lolhuman endpoints' },
  { key: 'LOLHUMAN_STICKER_KEY', label: 'Lolhuman sticker key', group: 'Media', hint: 'ATTP/TTP sticker maker' },
  { key: 'FGMODS_API_KEY', label: 'FGMods API key', group: 'Media', hint: 'Anime video endpoints' },
  { key: 'VELYN_API_KEY', label: 'Velyn API key', group: 'Integrations', hint: 'Roblox stalker lookup' },
  { key: 'OMDB_API_KEY', label: 'OMDb API key', group: 'Integrations', hint: 'IMDb movie/series lookup' },
  { key: 'OPENWEATHER_API_KEY', label: 'OpenWeather API key', group: 'Integrations', hint: 'Weather command' },
  { key: 'PIXABAY_API_KEY', label: 'Pixabay API key', group: 'Media', hint: 'Image and video search' },
  { key: 'TENOR_V1_API_KEY', label: 'Tenor v1 API key', group: 'Media', hint: 'Template image / GIF lookup' },
  { key: 'ANABOT_API_KEY', label: 'Anabot API key', group: 'Integrations', hint: 'Level-up card and fake tweet maker' },
  { key: 'CUKI_API_KEY', label: 'Cuki API key', group: 'AI', hint: 'Naya AI chat endpoint' },
  { key: 'MIFTAH_API_KEY', label: 'Miftah API key', group: 'Integrations', hint: 'Twitter download scraper' },
  { key: 'RAPIDAPI_KEY', label: 'RapidAPI key', group: 'Media', hint: 'All-in-one social downloader' },
  { key: 'PLAYCH2_API_KEY', label: 'PlayCh2 API key', group: 'Media', hint: 'Audio download fallback (SaveNow / Loader)' },
  { key: 'FGSI_API_KEY', label: 'FGSI API key', group: 'Media', hint: 'Video enhancer endpoint' },
  { key: 'SNAPANY_SECRET_KEY', label: 'SnapAny signing secret', group: 'Media', hint: 'HMAC signing for SnapAny extract requests' },
  { key: 'PINTEREST_CSRF_TOKEN', label: 'Pinterest CSRF token', group: 'Scraper sessions', hint: 'CSRF token for Pinterest download requests' },
  { key: 'PIESOCKET_API_KEY', label: 'PieSocket API key', group: 'Integrations', hint: 'Multiplayer mini-games realtime channel' },
  { key: 'PANEL_USER_EMAIL_DOMAIN', label: 'Panel account email domain', group: 'Pterodactyl', hint: 'Registers panel accounts as username@domain' },
]

function getEnvStatus() {
  require('../lib/env').loadEnv(require('./paths').ENV_FILE)
  const env = process.env
  const mask = (v) => (v ? 'configured' : 'missing')
  const items = ENV_INTEGRATIONS.map((item) => {
    let configured = Boolean(env[item.key] && String(env[item.key]).trim())
    if (item.key === 'GEMINI_API_KEY') configured = Boolean(env.GEMINI_API_KEY || env.GEMINI_API_KEYS)
    if (item.key === 'OWNER_NUMBER') configured = Boolean(env.OWNER_NUMBER || env.OWNER_NUMBERS)
    return {
      key: item.key,
      label: item.label,
      group: item.group,
      hint: item.hint,
      status: mask(configured),
      configured,
    }
  })
  return {
    envFileExists: fs.existsSync(require('./paths').ENV_FILE),
    fileExists: fs.existsSync(require('./paths').ENV_FILE),
    items,
    configuredCount: items.filter((i) => i.configured).length,
    totalCount: items.length,
  }
}

module.exports = { ConfigService, DEFAULTS, getEnvStatus, isValidTimezone, ENV_INTEGRATIONS }
