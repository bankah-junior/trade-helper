import { useEffect, useState } from 'react'

type Theme = 'system' | 'dark' | 'light'

function getSystemTheme(): 'dark' | 'light' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme) {
  const resolved = theme === 'system' ? getSystemTheme() : theme
  document.documentElement.setAttribute('data-theme', resolved)
}

export function useTheme(theme: Theme) {
  useEffect(() => {
    applyTheme(theme)

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = () => applyTheme('system')
      mq.addEventListener('change', handler)
      return () => mq.removeEventListener('change', handler)
    }
  }, [theme])
}

export function useWindowTheme() {
  const [theme, setTheme] = useState<Theme>('system')

  useEffect(() => {
    window.api.getSettings().then(settings => setTheme(settings.theme))
    return window.api.onThemeChange(setTheme)
  }, [])

  useTheme(theme)
}
