import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter, Routes, Route } from 'react-router-dom'
import App from './App'
import OverlayPage from './pages/OverlayPage'
import TimerPage from './pages/TimerPage'
import WidgetPage from './pages/WidgetPage'
import DetectionPage from './pages/DetectionPage'
import JournalPromptPage from './pages/JournalPromptPage'
import './styles/globals.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/overlay" element={<OverlayPage />} />
        <Route path="/timer"   element={<TimerPage />} />
        <Route path="/widget"  element={<WidgetPage />} />
        <Route path="/detection" element={<DetectionPage />} />
        <Route path="/journal-prompt" element={<JournalPromptPage />} />
        <Route path="/*"       element={<App />} />
      </Routes>
    </HashRouter>
  </React.StrictMode>
)
