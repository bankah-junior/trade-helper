import React, { useState, useEffect } from 'react'
import { Routes, Route, NavLink } from 'react-router-dom'
import { TrendingUp, BookOpen, Settings, BarChart2, Power } from 'lucide-react'
import TradePage from './pages/TradePage'
import JournalPage from './pages/JournalPage'
import StatsPage from './pages/StatsPage'
import SettingsPage from './pages/SettingsPage'
import { useTheme } from './hooks/useTheme'
import { AUTHOR_URL } from '../electron/types'
import './styles/App.css'

export default function App() {
  const [theme, setTheme] = useState<'system'|'dark'|'light'>('system')

  useTheme(theme)

  // Load saved theme on mount
  useEffect(() => {
    window.api.getSettings().then(s => setTheme(s.theme))
  }, [])

  // Listen for settings changes from SettingsPage
  useEffect(() => {
    const handler = (e: CustomEvent) => setTheme(e.detail)
    window.addEventListener('theme-change', handler as EventListener)
    return () => window.removeEventListener('theme-change', handler as EventListener)
  }, [])

  function handleQuit() {
    if (window.confirm('Quit Trade Helper? The app will stop monitoring MT5.')) {
      window.api.quit()
    }
  }

  return (
    <div className="app-shell">
      <nav className="sidebar">
        <div className="sidebar-logo">
          <img src={`${import.meta.env.BASE_URL}brand-mark.svg`} alt="" className="sidebar-brand-mark" />
          <div className="sidebar-brand-copy">
            <span>Trade Helper</span>
            <small>TRADE WITH DISCIPLINE</small>
          </div>
        </div>

        <NavLink to="/" end className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
          <TrendingUp size={18} />
          <span>Trade</span>
        </NavLink>
        <NavLink to="/journal" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
          <BookOpen size={18} />
          <span>Journal</span>
        </NavLink>
        <NavLink to="/stats" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
          <BarChart2 size={18} />
          <span>Stats</span>
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
          <Settings size={18} />
          <span>Settings</span>
        </NavLink>

        {/* Spacer pushes quit to the bottom */}
        <div style={{ flex: 1 }} />

        {/* Monitoring indicator */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 7,
          padding: '8px 12px', fontSize: 11, color: 'var(--text-muted)',
        }}>
          <span style={{
            width: 7, height: 7, borderRadius: '50%',
            background: '#22c55e',
            boxShadow: '0 0 6px #22c55e',
            flexShrink: 0,
          }} />
          Monitoring MT5
        </div>

        <div className="sidebar-credit">
          <span>Created by</span>
          <strong>Anthony Bekoe Bankah</strong>
          <a href={AUTHOR_URL} target="_blank" rel="noreferrer">@iambankah</a>
        </div>

        <button
          onClick={handleQuit}
          className="nav-item"
          style={{ border: 'none', background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer', color: '#ef4444' }}
        >
          <Power size={18} />
          <span>Quit</span>
        </button>
      </nav>

      <main className="main-content">
        <Routes>
          <Route path="/"        element={<TradePage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/stats"   element={<StatsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  )
}
