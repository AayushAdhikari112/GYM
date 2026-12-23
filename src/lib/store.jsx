/* eslint-disable react-refresh/only-export-components */
// App state comes from the API server (server/). The screens read one snapshot of the gym's data
// and every change is an API call followed by a refresh, so the server's rules always decide.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, setUnauthorizedHandler, tokenStore } from './api'
import { setDateMode, toISODate } from './utils'

const USER_KEY = 'forge_gym_user'
const TITLES = { owner: 'Owner', desk: 'Front desk', trainer: 'Trainer' }

const GymContext = createContext(null)

function loadUser() {
  try {
    if (!tokenStore.get()) return null
    const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function GymProvider({ children }) {
  const [user, setUser] = useState(loadUser)
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [skew, setSkew] = useState(0) // server clock (with test offset) minus this computer's clock
  const [tick, setTick] = useState(() => Date.now())
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const loading = useRef(null)

  const notify = useCallback((message, tone = 'green') => {
    setToast({ message, tone, id: Date.now() })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3600)
  }, [])

  const clearSession = useCallback(() => {
    tokenStore.clear()
    localStorage.removeItem(USER_KEY)
    sessionStorage.removeItem(USER_KEY)
    setUser(null)
    setState(null)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession()
      notify('Your session ended. Please sign in again.', 'amber')
    })
  }, [clearSession, notify])

  /** Reloads everything from the server. Calls made while one is running share it. */
  const refresh = useCallback(async () => {
    if (loading.current) return loading.current
    loading.current = (async () => {
      try {
        const snap = await api.get('/snapshot')
        setSkew(Date.parse(snap.meta.now) - Date.now())
        setTick(Date.now())
        setDateMode(snap.settings?.calendar) // before the render that uses it
        setState(snap)
        setLoadError('')
        return snap
      } catch (e) {
        setLoadError(e.message)
        return null
      } finally {
        loading.current = null
      }
    })()
    return loading.current
  }, [])

  // load on sign-in, then keep fresh: the scheduler, door and payment link change data on the server
  useEffect(() => {
    if (!user) return
    refresh()
    const poll = setInterval(() => document.visibilityState === 'visible' && refresh(), 30000)
    const clock = setInterval(() => setTick(Date.now()), 30000)
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(poll)
      clearInterval(clock)
      window.removeEventListener('focus', onFocus)
    }
  }, [user, refresh])

  const now = useMemo(() => new Date(tick + skew), [tick, skew])
  const today = toISODate(now)

  /**
   * Runs an API call, then reloads the data. Shows the server's message if it fails.
   * Returns the call's result, or undefined when it failed.
   */
  const run = useCallback(
    async (fn, { refresh: reload = true } = {}) => {
      try {
        const res = await fn(api)
        if (reload) await refresh()
        return res
      } catch (e) {
        notify(e.message || 'Something went wrong', 'red')
        return undefined
      }
    },
    [refresh, notify],
  )

  const login = useCallback(async (email, password, remember) => {
    const res = await api.post('/auth/login', { email, password }, { auth: false })
    tokenStore.set(res.token, remember)
    const u = { ...res.user, title: TITLES[res.user.role] || res.user.role }
    ;(remember ? localStorage : sessionStorage).setItem(USER_KEY, JSON.stringify(u))
    setUser(u)
    return u
  }, [])

  const logout = useCallback(() => clearSession(), [clearSession])

  const advanceClock = useCallback((days) => run((a) => a.post('/dev/clock', { days })), [run])
  const resetClock = useCallback(() => run((a) => a.post('/dev/clock', { reset: true })), [run])
  const resetData = useCallback(() => run((a) => a.post('/dev/reset')), [run])

  const value = {
    state,
    user,
    now,
    today,
    run,
    refresh,
    notify,
    toast,
    login,
    logout,
    loadError,
    advanceClock,
    resetClock,
    resetData,
    isOwner: user?.role === 'owner',
  }
  return <GymContext.Provider value={value}>{children}</GymContext.Provider>
}

export function useGym() {
  return useContext(GymContext)
}
