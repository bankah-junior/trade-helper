import React, { useState } from 'react'
import { Routes, Route, NavLink } from 'react-router-dom'
import { TrendingUp, BookOpen, Settings, BarChart2 } from 'lucide-react'
import TradePage from './pages/TradePage'
import JournalPage from './pages/JournalPage'
import StatsPage from './pages/StatsPage'
import SettingsPage from './pages/SettingsPage'
import './styles/App.css'

export default function App() {
  return (
    <div className="app-shell">
      <nav className="sidebar">
        <div className="sidebar-logo">
          <TrendingUp size={22} color="#3b82f6" />
          <span>Trade Helper</span>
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
      </nav>
      <main className="main-content">
        <Routes>
          <Route path="/" element={<TradePage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  )
}
