import React, { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import type { AppSettings } from '../../electron/types'

const DEFAULT: AppSettings = {
  unlockCountdownSeconds: 60,
  mt5ProcessName: 'terminal64.exe',
  theme: 'dark',
  motivationalQuotes: true,
  pythonPath: 'python',
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT)
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    window.api.getSettings().then(s => { setSettings(s); setLoading(false) })
  }, [])

  async function handleSave() {
    await window.api.setSettings(settings)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  if (loading) return <div className="page-title">Loading...</div>

  return (
    <div>
      <h1 className="page-title">Settings</h1>

      <div className="card">
        <h3 style={{ marginBottom: 20, fontWeight: 700 }}>Lock Behaviour</h3>
        <div className="form-grid">
          <div className="form-group">
            <label>Unlock countdown (seconds)</label>
            <input type="number" min={10} max={300}
              value={settings.unlockCountdownSeconds}
              onChange={e => setSettings(s => ({ ...s, unlockCountdownSeconds: Number(e.target.value) }))} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>How long you must wait before the overlay closes. Min 10s.</span>
          </div>

          <div className="form-group">
            <label>MT5 process name</label>
            <input type="text" value={settings.mt5ProcessName}
              onChange={e => setSettings(s => ({ ...s, mt5ProcessName: e.target.value }))}
              placeholder="terminal64.exe" />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Default: <code>terminal64.exe</code>. Use full path for custom installs.
            </span>
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 20, fontWeight: 700 }}>MT5 Python Bridge</h3>
        <div className="form-grid">
          <div className="form-group full-width">
            <label>Python executable path</label>
            <input type="text" value={settings.pythonPath}
              onChange={e => setSettings(s => ({ ...s, pythonPath: e.target.value }))}
              placeholder="python" />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Usually just <code>python</code> or <code>python3</code>. Use a full path if you have multiple Python installs,
              e.g. <code>C:\Python312\python.exe</code>. The MetaTrader5 package must be installed in that environment:&nbsp;
              <code>pip install MetaTrader5</code>
            </span>
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 20, fontWeight: 700 }}>Display</h3>
        <div className="form-grid">
          <div className="form-group">
            <label>Motivational quotes on overlay</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {[true, false].map(v => (
                <button key={String(v)} onClick={() => setSettings(s => ({ ...s, motivationalQuotes: v }))} style={{
                  flex: 1, padding: '10px', borderRadius: 8, border: 'none', fontWeight: 600, fontSize: 13, cursor: 'pointer',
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

      <button className="btn btn-primary" onClick={handleSave} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Save size={16} />
        {saved ? 'Saved ✓' : 'Save Settings'}
      </button>

      {/* Data location info — useful for manual cleanup on macOS */}
      <div style={{ marginTop: 24, padding: '14px 16px', background: 'var(--bg-secondary)', borderRadius: 8, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>
        <strong style={{ color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>Data location</strong>
        <span style={{ fontFamily: 'monospace' }}>
          Windows: %APPDATA%\Trade Helper\trade-helper.json<br />
          macOS: ~/Library/Application Support/Trade Helper/trade-helper.json<br />
          Linux: ~/.config/Trade Helper/trade-helper.json
        </span>
        <span style={{ display: 'block', marginTop: 6 }}>
          On Windows, the uninstaller will offer to delete this file. On macOS/Linux, delete it manually to wipe all data.
        </span>
      </div>
    </div>
  )
}
