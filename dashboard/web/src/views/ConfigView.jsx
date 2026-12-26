import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { useConfirm, useToast } from '../lib/context.jsx'
import { clone, getPath } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, NoteBox, Spinner, Switch } from '../components/ui.jsx'

const TIMEZONES = [
  'UTC', 'Africa/Lagos', 'Africa/Accra', 'Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Cairo',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Istanbul', 'Asia/Jakarta', 'Asia/Kuala_Lumpur',
  'Asia/Singapore', 'Asia/Manila', 'Asia/Bangkok', 'Asia/Kolkata', 'Asia/Karachi', 'Asia/Dhaka', 'Asia/Dubai',
  'Asia/Tokyo', 'Asia/Seoul', 'Australia/Sydney', 'Pacific/Auckland', 'America/New_York', 'America/Chicago',
  'America/Denver', 'America/Los_Angeles', 'America/Sao_Paulo',
]

export const CONFIG_SECTIONS = [
  {
    title: 'Brand & identity', icon: 'sparkles',
    fields: [
      { key: 'botName', label: 'Bot name', type: 'text', placeholder: 'IBUKUN MD', desc: 'Shown in menus, greetings and the dashboard.' },
      { key: 'ownerName', label: 'Owner name', type: 'text', placeholder: 'Ibukun', desc: 'How the bot refers to its owner.' },
      { key: 'prefix', label: 'Command prefix', type: 'text', placeholder: '.', desc: '1–3 characters, e.g. . or ! (cannot contain spaces or start with /).' },
      { key: 'timezone', label: 'Timezone', type: 'text', list: 'tz-list', placeholder: 'Africa/Lagos', desc: 'IANA timezone used for time-based replies.' },
      { key: 'description', label: 'Description', type: 'textarea', span: 2, rows: 2, desc: 'Short blurb shown in menu headers and info replies.' },
    ],
  },
  {
    title: 'Contacts & channels', icon: 'phone',
    fields: [
      { key: 'ownerNumber', label: 'Owner number(s)', type: 'text', placeholder: '6281234567890', desc: 'Digits with country code; comma-separate multiple owners.' },
      { key: 'botNumber', label: 'Bot number', type: 'text', placeholder: '6281234567890', desc: 'Optional host number used in some messages.' },
      { key: 'website', label: 'Website', type: 'text', placeholder: 'https://example.com', desc: 'Linked in menus and info replies.' },
      { key: 'supportGroup', label: 'Support group link', type: 'text', placeholder: 'https://chat.whatsapp.com/…', desc: 'Invite link shown to users who need help.' },
      { key: 'whatsappChannel', label: 'WhatsApp channel link', type: 'text', placeholder: 'https://whatsapp.com/channel/…', desc: 'Channel URL shown in menus.' },
      { key: 'channelJid', label: 'Channel JID', type: 'text', placeholder: '120363…@newsletter', desc: 'Newsletter JID the bot follows or reads.' },
      { key: 'channelName', label: 'Channel name', type: 'text', placeholder: 'IBUKUN MD Updates', desc: 'Display name for the configured channel.' },
      { key: 'scriptUrl', label: 'Script URL', type: 'text', placeholder: 'https://github.com/…', desc: 'Where users can get the bot script.' },
    ],
  },
  {
    title: 'Media & stickers', icon: 'file',
    fields: [
      { key: 'thumbnail', label: 'Menu thumbnail', type: 'text', placeholder: 'https://… or images/thumb.jpg', desc: 'Image shown above menus (URL or local path).' },
      { key: 'thumbnailvid', label: 'Menu video', type: 'text', placeholder: 'https://… or media/menu.mp4', desc: 'Optional video used in menu replies.' },
      { key: 'music', label: 'Menu audio', type: 'text', placeholder: 'https://… or media/menu.mp3', desc: 'Audio attached to menu replies.' },
      { key: 'welcomeBg', label: 'Welcome background', type: 'text', placeholder: 'https://… or images/welcome.jpg', desc: 'Background for welcome messages.' },
      { key: 'goodbyeBg', label: 'Goodbye background', type: 'text', placeholder: 'https://… or images/bye.jpg', desc: 'Background for goodbye messages.' },
      { key: 'stickerPack', label: 'Sticker pack name', type: 'text', placeholder: 'IBUKUN MD', desc: 'Pack name written into sticker metadata.' },
      { key: 'stickerAuthor', label: 'Sticker author', type: 'text', placeholder: 'Crafted by Ibukun', desc: 'Author written into sticker metadata.' },
    ],
  },
  {
    title: 'Behavior', icon: 'sliders',
    toggles: [
      { key: 'publicMode', label: 'Public mode', desc: 'When off, only owners can use the bot (self mode).' },
      { key: 'autoRead', label: 'Auto read', desc: 'Mark incoming chats as read automatically.' },
      { key: 'autoTyping', label: 'Auto typing', desc: 'Show a typing presence indicator while processing.' },
      { key: 'autoRecord', label: 'Auto recording', desc: 'Show a recording presence indicator while processing.' },
      { key: 'autoReact', label: 'Auto react', desc: 'React to commands with an emoji.' },
      { key: 'autoReactStatus', label: 'Auto react to status', desc: 'React to contacts\' WhatsApp status updates.' },
      { key: 'autoBlockCalls', label: 'Auto block calls', desc: 'Automatically block incoming callers.' },
      { key: 'channelSecurity', label: 'Channel security gate', desc: 'Require users to follow your channels before commands run.' },
    ],
  },
  {
    title: 'Dashboard', icon: 'server',
    toggles: [
      { key: 'dashboard.autoRestart', label: 'Auto restart preference', desc: 'Stored preference for external process supervisors that restart the bot.' },
    ],
    fields: [
      { key: 'dashboard.logRetention', label: 'Log retention', type: 'number', min: 100, max: 5000, desc: 'How many log lines the live buffer keeps (100–5000).' },
    ],
  },
]

function valuesFromConfig(cfg) {
  const out = {}
  for (const sec of CONFIG_SECTIONS) {
    for (const f of sec.fields || []) {
      const v = getPath(cfg, f.key)
      out[f.key] = v === undefined || v === null ? '' : String(v)
    }
    for (const t of sec.toggles || []) {
      out[t.key] = Boolean(getPath(cfg, t.key))
    }
  }
  return out
}

function buildPatch(values, initial) {
  const patch = {}
  const assign = (key, value) => {
    if (key.startsWith('dashboard.')) {
      if (!patch.dashboard) patch.dashboard = {}
      patch.dashboard[key.slice('dashboard.'.length)] = value
    } else {
      patch[key] = value
    }
  }
  for (const sec of CONFIG_SECTIONS) {
    for (const f of sec.fields || []) {
      const raw = values[f.key]
      const orig = getPath(initial, f.key)
      if (f.type === 'number') {
        const num = raw === '' ? NaN : Number(raw)
        const origNum = Number(orig)
        if (Number.isFinite(num) && Number.isFinite(origNum) && num === origNum) continue
        assign(f.key, Number.isFinite(num) ? num : null)
      } else {
        const text = String(raw ?? '').trim()
        if (text === String(orig ?? '')) continue
        assign(f.key, text)
      }
    }
    for (const t of sec.toggles || []) {
      const val = Boolean(values[t.key])
      if (val === Boolean(getPath(initial, t.key))) continue
      assign(t.key, val)
    }
  }
  return patch
}

function countPatch(patch) {
  let count = 0
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'dashboard') count += Object.keys(value || {}).length
    else count += 1
  }
  return count
}

const fieldDomId = (key) => `cfg-${key.replace(/\./g, '-')}`

export function ConfigView() {
  const toast = useToast()
  const confirm = useConfirm()
  const [initial, setInitial] = useState(null)
  const [values, setValues] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const res = await api.get('/api/config')
      const cfg = clone(res.config)
      setInitial(cfg)
      setValues(valuesFromConfig(cfg))
      setFieldErrors({})
    } catch (err) {
      setLoadError((err && err.message) || 'Could not load settings')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const patch = useMemo(() => (values && initial ? buildPatch(values, initial) : {}), [values, initial])
  const dirtyCount = useMemo(() => countPatch(patch), [patch])

  const setValue = useCallback((key, value) => {
    setValues((cur) => (cur ? { ...cur, [key]: value } : cur))
    setFieldErrors((cur) => {
      if (!(key in cur)) return cur
      const next = { ...cur }
      delete next[key]
      return next
    })
  }, [])

  const focusField = (key) => {
    const el = document.getElementById(fieldDomId(key))
    if (el && typeof el.focus === 'function') el.focus()
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    if (saving || !initial) return
    if (!dirtyCount) {
      toast('No changes to save', 'info')
      return
    }
    setSaving(true)
    setFieldErrors({})
    try {
      const out = await api.patch('/api/config', { patch })
      const cfg = clone(out.config)
      setInitial(cfg)
      setValues(valuesFromConfig(cfg))
      toast('Settings saved — restart the bot to apply them', 'ok', 5000)
    } catch (err) {
      const errors = err && err.data && err.data.errors
      if (errors && typeof errors === 'object') {
        const flat = {}
        for (const [k, v] of Object.entries(errors)) flat[k] = String(v)
        setFieldErrors(flat)
        const firstKey = Object.keys(flat)[0]
        if (firstKey) focusField(firstKey)
        toast('Some settings are invalid — check the highlighted fields', 'err', 5200)
      } else {
        toast((err && err.message) || 'Could not save settings', 'err')
      }
    } finally {
      setSaving(false)
    }
  }

  const onDiscard = () => {
    if (!initial || !values) return
    if (!dirtyCount) {
      toast('No unsaved changes', 'info')
      return
    }
    setValues(valuesFromConfig(initial))
    setFieldErrors({})
    toast('Reverted unsaved changes', 'info')
  }

  const onReload = async () => {
    if (dirtyCount) {
      const ok = await confirm({
        title: 'Reload from disk?',
        body: 'Your unsaved changes will be discarded and the form will be filled with the values currently saved on disk.',
        confirmLabel: 'Reload',
        danger: true,
      })
      if (!ok) return
    }
    setReloading(true)
    try {
      const fresh = await api.get('/api/config')
      const cfg = clone(fresh.config)
      setInitial(cfg)
      setValues(valuesFromConfig(cfg))
      setFieldErrors({})
      toast('Reloaded settings from disk', 'info')
    } catch (err) {
      toast((err && err.message) || 'Could not reload settings', 'err')
    } finally {
      setReloading(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <div className="loading-block"><Spinner size={22} /><span>Loading settings…</span></div>
      </Card>
    )
  }

  if (loadError || !initial || !values) {
    return (
      <Card>
        <NoteBox tone="bad" icon="alert">
          <strong>Could not load settings.</strong> {loadError || 'Unknown error'}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={load}>Try again</button>
          </div>
        </NoteBox>
      </Card>
    )
  }

  const renderField = (f) => {
    const id = fieldDomId(f.key)
    const value = values[f.key] ?? ''
    const error = fieldErrors[f.key]
    const common = {
      id,
      className: `${f.type === 'textarea' ? 'textarea' : 'input'} ${error ? 'invalid' : ''}`,
      value,
      'data-field': f.key,
      'aria-invalid': error ? 'true' : undefined,
      onChange: (e) => setValue(f.key, e.target.value),
    }
    return (
      <div className={`field ${f.span === 2 ? 'span-2' : ''}`} key={f.key}>
        <label htmlFor={id}>{f.label}</label>
        {f.type === 'textarea' ? (
          <textarea rows={f.rows || 2} placeholder={f.placeholder} {...common} />
        ) : (
          <input
            type={f.type === 'number' ? 'number' : 'text'}
            inputMode={f.type === 'number' ? 'numeric' : undefined}
            min={f.min}
            max={f.max}
            step={f.type === 'number' ? 1 : undefined}
            placeholder={f.placeholder}
            list={f.list || undefined}
            autoComplete="off"
            spellCheck={f.type === 'number' ? undefined : false}
            {...common}
          />
        )}
        {f.desc ? <div className="desc">{f.desc}</div> : null}
        {error ? <div className="field-error" data-error-for={f.key} role="alert">{error}</div> : null}
      </div>
    )
  }

  const renderToggle = (t) => {
    const id = fieldDomId(t.key)
    const checked = Boolean(values[t.key])
    return (
      <div className="toggle-row" key={t.key}>
        <div className="toggle-text">
          <strong>{t.label}</strong>
          <span>{t.desc}</span>
        </div>
        <Switch id={id} checked={checked} onChange={(next) => setValue(t.key, next)} label={t.label} />
      </div>
    )
  }

  return (
    <div className="stack">
      <NoteBox tone="info" icon="info">
        <strong>Runtime settings.</strong> Saved to <code className="mono">database/runtime_config.json</code>. Restart the bot after saving so the handler loads the new values.
      </NoteBox>

      <form id="cfg-form" className="card cfg-form" onSubmit={onSubmit} noValidate>
        <datalist id="tz-list">
          {TIMEZONES.map((z) => <option value={z} key={z} />)}
        </datalist>

        {CONFIG_SECTIONS.map((sec) => (
          <fieldset className="form-section" key={sec.title}>
            <legend className="form-section-title">
              <span className="form-section-icon"><Icon name={sec.icon} size={15} /></span>
              {sec.title}
            </legend>
            {sec.fields ? (
              <div className="form-grid">
                {sec.fields.map(renderField)}
              </div>
            ) : null}
            {sec.toggles ? (
              <div className={`toggle-list ${sec.fields ? 'with-fields' : ''}`}>
                {sec.toggles.map(renderToggle)}
              </div>
            ) : null}
          </fieldset>
        ))}

        <div className="form-actions">
          <span className={`small cfg-dirty ${dirtyCount ? 'dirty' : ''}`} aria-live="polite">
            {dirtyCount ? `${dirtyCount} unsaved change${dirtyCount === 1 ? '' : 's'}` : 'No unsaved changes'}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReload} disabled={reloading || saving} aria-label="Reload from disk">
            {reloading ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} <span className="hide-sm">Reload from disk</span><span className="show-sm">Reload</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDiscard} disabled={!dirtyCount || saving} aria-label="Discard changes">
            <span className="hide-sm">Discard changes</span><span className="show-sm">Discard</span>
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving} aria-label="Save changes">
            {saving ? <Spinner size={14} /> : <Icon name="check" size={14} />} <span className="hide-sm">{saving ? 'Saving…' : 'Save changes'}</span><span className="show-sm">{saving ? 'Saving…' : 'Save'}</span>
          </button>
        </div>
      </form>
    </div>
  )
}
