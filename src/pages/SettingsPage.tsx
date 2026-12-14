import React, { useEffect, useState } from 'react'
import type { AppSettings } from '../../electron/types'
import { Save } from 'lucide-react'

const DEFAULT: AppSettings = {
  unlockCountdownSeconds: 60,
  mt5ProcessName: 'terminal64.exe',
  theme: 'dark',
  motivationalQuotes: true,
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT)
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    window.api.getSettings().then(s => {
      setSettings(s)
      setLoading(false)
    })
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
            <input
              type="number"
              min={10}
              max={300}
              value={settings.unlockCountdownSeconds}
              onChange={e => setSettings(s => ({ ...s, unlockCountdownSeconds: Number(e.target.value) }))}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>How long you must wait before the overlay closes. Minimum 10s.</span>
          </div>

          <div className="form-group">
            <label>MT5 process name / full path</label>
            <input
              type="text"
              value={settings.mt5ProcessName}
              onChange={e => setSettings(s => ({ ...s, mt5ProcessName: e.target.value }))}
              placeholder="terminal64.exe"
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Windows default: <code>terminal64.exe</code>. For a custom install, paste the full path.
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
                <button
                  key={String(v)}
                  onClick={() => setSettings(s => ({ ...s, motivationalQuotes: v }))}
                  style={{
                    flex: 1, padding: '10px', borderRadius: 8, border: 'none', fontWeight: 600, fontSize: 13, cursor: 'pointer',
                    background: settings.motivationalQuotes === v ? 'var(--accent)' : 'var(--bg-input)',
                    color: settings.motivationalQuotes === v ? 'white' : 'var(--text-secondary)',
                  }}
                >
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
    </div>
  )
}

