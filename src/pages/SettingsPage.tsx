import React, { useEffect, useState } from 'react'
import { Save, Moon, Sun, Monitor, Plus, X } from 'lucide-react'
import type { AppSettings } from '../../electron/types'
import { DEFAULT_PRICE_SYMBOL_MAPPINGS } from '../../electron/priceAlert'

const DEFAULT: AppSettings = {
  unlockCountdownSeconds: 60,
  managementCountdownSeconds: 30,
  mt5ProcessName: 'terminal64.exe',
  theme: 'system',
  motivationalQuotes: true,
  pythonPath: 'python',
  blockedApps: [],
  lockStyle: 'widget',
  showWidget: true,
  priceSymbolMappings: DEFAULT_PRICE_SYMBOL_MAPPINGS,
  mt5LockScope: 'trade-instance',
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT)
  const [saved, setSaved]       = useState(false)
  const [loading, setLoading]   = useState(true)
  const [notice, setNotice]     = useState('')

  useEffect(() => {
    window.api.getSettings().then(s => { setSettings(s); setLoading(false) })
  }, [])

  async function handleSave() {
    const { message } = await window.api.setSettings(settings)
    // Show what was actually stored: limits apply, and a lock holds some settings
    const stored = await window.api.getSettings()
    setSettings(stored)
    setNotice(message ?? '')
    // Notify App.tsx to re-apply theme without a full reload
    window.dispatchEvent(new CustomEvent('theme-change', { detail: stored.theme }))
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  if (loading) return <div className="page-title">Loading...</div>

  return (
    <div>
      <h1 className="page-title">Settings</h1>

      {/* Theme */}
      <div className="card">
        <h3 style={{ marginBottom: 20, fontWeight: 700 }}>Appearance</h3>
        <div className="form-group">
          <label>Theme</label>
          <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
            {([
              { value: 'system', icon: <Monitor size={16} />, label: 'System' },
              { value: 'dark',   icon: <Moon size={16} />,    label: 'Dark'   },
              { value: 'light',  icon: <Sun size={16} />,     label: 'Light'  },
            ] as const).map(t => (
              <button key={t.value} onClick={() => setSettings(s => ({ ...s, theme: t.value }))}
                style={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  gap: 8, padding: '10px', borderRadius: 8, border: 'none',
                  fontWeight: 600, fontSize: 13, cursor: 'pointer',
                  background: settings.theme === t.value ? 'var(--accent)' : 'var(--bg-input)',
                  color:      settings.theme === t.value ? 'white' : 'var(--text-secondary)',
                }}>
                {t.icon}{t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Lock behaviour */}
      <div className="card">
        <h3 style={{ marginBottom: 20, fontWeight: 700 }}>Lock Behaviour</h3>
        <div className="form-grid">
          <div className="form-group full-width">
            <label>MT5 lock scope</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {([
                { value: 'trade-instance', label: "Trade's instance" },
                { value: 'all-instances', label: 'All instances' },
              ] as const).map(option => (
                <button key={option.value}
                  onClick={() => setSettings(s => ({ ...s, mt5LockScope: option.value }))}
                  style={{
                    flex: 1, padding: 10, borderRadius: 8, border: 'none',
                    fontWeight: 600, fontSize: 13,
                    background: settings.mt5LockScope === option.value ? 'var(--accent)' : 'var(--bg-input)',
                    color: settings.mt5LockScope === option.value ? 'white' : 'var(--text-secondary)',
                  }}>
                  {option.label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              By default, only the MT5 terminal that owns the selected trade is blocked. Choose all instances to block every terminal using the configured process name.
            </span>
          </div>
          <div className="form-group">
            <label>Close countdown (seconds)</label>
            <input type="number" min={10} max={300}
              value={settings.unlockCountdownSeconds}
              onChange={e => setSettings(s => ({ ...s, unlockCountdownSeconds: Number(e.target.value) }))} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Cooling-off wait when you choose to close the trade. Min 10s.
            </span>
          </div>
          <div className="form-group">
            <label>Management window (seconds)</label>
            <input type="number" min={15} max={120}
              value={settings.managementCountdownSeconds}
              onChange={e => setSettings(s => ({ ...s, managementCountdownSeconds: Number(e.target.value) }))} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              How long MT5 stays unlocked for breakeven/trail/partial adjustments. Default 30s.
            </span>
          </div>
        </div>
      </div>

      {/* Lock style */}
      <div className="card">
        <h3 style={{ marginBottom: 8, fontWeight: 700 }}>Lock Mode Style</h3>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
          <strong style={{ color: 'var(--text-secondary)' }}>Widget</strong> (default) — a small draggable panel. MT5 is killed so the fullscreen overlay isn't needed.<br />
          <strong style={{ color: 'var(--text-secondary)' }}>Fullscreen</strong> — classic overlay covering the MT5 display.
        </p>
        <div className="form-grid">
          <div className="form-group">
            <label>Style</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {([
                { value: 'widget',     label: '🪟 Widget' },
                { value: 'fullscreen', label: '🔒 Fullscreen' },
              ] as const).map(s => (
                <button key={s.value} onClick={() => setSettings(st => ({ ...st, lockStyle: s.value }))}
                  style={{
                    flex: 1, padding: '10px', borderRadius: 8, border: 'none',
                    fontWeight: 600, fontSize: 13, cursor: 'pointer',
                    background: settings.lockStyle === s.value ? 'var(--accent)' : 'var(--bg-input)',
                    color: settings.lockStyle === s.value ? 'white' : 'var(--text-secondary)',
                  }}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          {settings.lockStyle === 'widget' && (
            <div className="form-group">
              <label>Show widget by default</label>
              <div style={{ display: 'flex', gap: 8 }}>
                {[true, false].map(v => (
                  <button key={String(v)} onClick={() => setSettings(st => ({ ...st, showWidget: v }))}
                    style={{
                      flex: 1, padding: '10px', borderRadius: 8, border: 'none',
                      fontWeight: 600, fontSize: 13, cursor: 'pointer',
                      background: settings.showWidget === v ? 'var(--accent)' : 'var(--bg-input)',
                      color: settings.showWidget === v ? 'white' : 'var(--text-secondary)',
                    }}>
                    {v ? 'Show' : 'Hidden'}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Hidden still runs in background — toggle from Trade page when locked.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* MT5 */}
      <div className="card">
        <h3 style={{ marginBottom: 8, fontWeight: 700 }}>Price feed symbol mappings</h3>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
          Common dot suffixes such as .m are stripped automatically. Add an exact mapping for other broker aliases; defaults map GOLD to XAUUSD and US100/NAS100 to USTEC_X100.
        </p>
        <PriceSymbolMappings
          mappings={settings.priceSymbolMappings}
          onChange={priceSymbolMappings => setSettings(s => ({ ...s, priceSymbolMappings }))}
        />
      </div>

      {/* MT5 */}
      <div className="card">
        <h3 style={{ marginBottom: 20, fontWeight: 700 }}>MT5 Connection</h3>
        <div className="form-grid">
          <div className="form-group">
            <label>MT5 process name</label>
            <input type="text" value={settings.mt5ProcessName}
              onChange={e => setSettings(s => ({ ...s, mt5ProcessName: e.target.value }))}
              placeholder="terminal64.exe" />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Default: <code>terminal64.exe</code>. Use full path for custom installs.
            </span>
          </div>
          <div className="form-group">
            <label>Python executable</label>
            <input type="text" value={settings.pythonPath}
              onChange={e => setSettings(s => ({ ...s, pythonPath: e.target.value }))}
              placeholder="python" />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Path to Python with MetaTrader5 installed. e.g. <code>C:\Python312\python.exe</code>
            </span>
          </div>
          <div className="form-group">
            <label>Motivational quotes on overlay</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {[true, false].map(v => (
                <button key={String(v)} onClick={() => setSettings(s => ({ ...s, motivationalQuotes: v }))} style={{
                  flex: 1, padding: '10px', borderRadius: 8, border: 'none',
                  fontWeight: 600, fontSize: 13, cursor: 'pointer',
                  background: settings.motivationalQuotes === v ? 'var(--accent)' : 'var(--bg-input)',
                  color: settings.motivationalQuotes === v ? 'white' : 'var(--text-secondary)',
                }}>
                  {v ? 'On' : 'Off'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Blocked apps */}
      <div className="card">
        <h3 style={{ marginBottom: 8, fontWeight: 700 }}>Block apps when locked</h3>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
          These apps will be killed when you activate lock mode. Add process names (e.g. <code>chrome.exe</code>, <code>Discord.exe</code>).
        </p>
        <BlockedAppsList
          apps={settings.blockedApps}
          onChange={apps => setSettings(s => ({ ...s, blockedApps: apps }))}
        />
      </div>

      <button className="btn btn-primary" onClick={handleSave} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>        <Save size={16} />
        {saved ? 'Saved ✓' : 'Save Settings'}
      </button>
      {notice && <p role="status" style={{ marginTop: 10, color: 'var(--warning)', fontSize: 13 }}>{notice}</p>}

      <div style={{ marginTop: 24, padding: '14px 16px', background: 'var(--bg-secondary)', borderRadius: 8, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <strong style={{ color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>Data location</strong>
        <span style={{ fontFamily: 'monospace' }}>
          Windows: %APPDATA%\trade-helper\trade-helper.json<br />
          macOS: ~/Library/Application Support/trade-helper/trade-helper.json<br />
          Linux: ~/.config/trade-helper/trade-helper.json
        </span>
        <span style={{ display: 'block', marginTop: 6 }}>
          On Windows, the uninstaller will offer to delete this file. On macOS/Linux, delete it and any copies beside it (names starting with trade-helper.json) to wipe all data.
        </span>
      </div>
    </div>
  )
}

function PriceSymbolMappings({
  mappings,
  onChange,
}: {
  mappings: Record<string, string>
  onChange: (mappings: Record<string, string>) => void
}) {
  const [mt5Symbol, setMt5Symbol] = useState('')
  const [feedSymbol, setFeedSymbol] = useState('')
  const entries = Object.entries(mappings ?? {})

  function addMapping() {
    const key = mt5Symbol.trim().toUpperCase()
    const value = feedSymbol.trim().toUpperCase()
    if (!key || !value) return
    onChange({ ...mappings, [key]: value })
    setMt5Symbol('')
    setFeedSymbol('')
  }

  return (
    <div>
      {entries.map(([key, value]) => (
        <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ flex: 1, fontFamily: 'monospace' }}>{key}</span>
          <span style={{ color: 'var(--text-muted)' }}>→</span>
          <span style={{ flex: 1, fontFamily: 'monospace' }}>{value}</span>
          <button className="btn btn-ghost" onClick={() => {
            const next = { ...mappings }
            delete next[key]
            onChange(next)
          }} aria-label={`Remove mapping for ${key}`} style={{ padding: 6 }}>
            <X size={14} />
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        <input value={mt5Symbol} onChange={e => setMt5Symbol(e.target.value)}
          placeholder="MT5 symbol (e.g. GOLD)" aria-label="MT5 symbol" />
        <input value={feedSymbol} onChange={e => setFeedSymbol(e.target.value)}
          placeholder="BiQuote symbol (e.g. XAUUSD)" aria-label="BiQuote symbol" />
        <button className="btn btn-primary" onClick={addMapping} style={{ padding: '8px 14px' }}>
          <Plus size={14} />
        </button>
      </div>
    </div>
  )
}

function BlockedAppsList({ apps, onChange }: { apps: string[]; onChange: (a: string[]) => void }) {
  const [input, setInput] = useState('')

  function add() {
    const v = input.trim()
    if (!v || apps.includes(v)) return
    onChange([...apps, v])
    setInput('')
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
          placeholder="e.g. chrome.exe"
          style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--text-primary)', fontSize: 13, outline: 'none' }}
        />
        <button className="btn btn-primary" onClick={add} style={{ padding: '8px 14px' }}>
          <Plus size={14} />
        </button>
      </div>
      {apps.length === 0 && (
        <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>No apps configured — only MT5 is blocked.</p>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {apps.map(a => (
          <span key={a} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 999, padding: '4px 10px 4px 12px', fontSize: 12, fontFamily: 'monospace' }}>
            {a}
            <button onClick={() => onChange(apps.filter(x => x !== a))}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 0 }}>
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
