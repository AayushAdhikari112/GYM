import { useState } from 'react'
import { ArrowRight, Dumbbell, Eye, EyeOff, Lock, Mail, ShieldCheck, Sparkles } from 'lucide-react'
import { useGym } from '../lib/store'
import { USERS } from '../lib/seed'

const HIGHLIGHTS = [
  ['Automatic', 'Reminders and lock-outs'],
  ['Approvals', 'Discounts and refunds'],
  ['Audit log', 'Every money action'],
]

export default function LoginPage() {
  const { login } = useGym()
  const [email, setEmail] = useState(USERS[0].email)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setInfo('')
    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      return
    }
    setBusy(true)
    try {
      await login(email.trim().toLowerCase(), password, remember)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] bg-[#f4f6f7]">
      {/* Left Brand Showcase */}
      <section
        aria-label="FORGE Gym overview"
        className="hidden lg:flex flex-col justify-between p-10 xl:p-12 bg-[#202521] text-[#f3f6f3] relative overflow-hidden"
      >
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full opacity-20 blur-3xl"
          style={{ background: 'radial-gradient(circle, #dcff52 0%, transparent 70%)' }}
        />

        <div className="relative z-10 flex items-center gap-3 font-[Manrope] text-lg font-bold tracking-[2px]">
          <div className="w-9 h-9 grid place-items-center rounded-lg bg-[#dcff52] text-[#202521] -rotate-3 shadow-sm">
            <Dumbbell size={20} strokeWidth={2.5} />
          </div>
          <span>FORGE</span>
        </div>

        <div className="relative z-10 max-w-md my-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-[#384139] bg-[#29302a] text-[#dcff52] text-xs font-semibold tracking-wide">
            <Sparkles size={14} />
            <span>Studio Operations Suite</span>
          </div>
          <h1 className="mt-5 mb-4 text-white font-[Manrope] text-4xl xl:text-[42px] font-bold leading-[1.12] tracking-tight">
            Command your gym floor with clarity.
          </h1>
          <p className="text-[#adb6ad] text-[15px] leading-relaxed">
            Renewals, reminders, receipts and door access run by themselves. You only hear about what needs a decision.
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-3 gap-3 max-w-md">
          {HIGHLIGHTS.map(([a, b]) => (
            <div key={a} className="p-4 rounded-xl border border-[#313932] bg-white/[0.03] backdrop-blur-sm">
              <strong className="block text-[#dcff52] font-[Manrope] text-base font-bold">{a}</strong>
              <span className="block mt-1 text-[#9aa39a] text-[11px]">{b}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Right Sign-In Form */}
      <section className="grid place-items-center p-6 sm:p-8">
        <div className="w-full max-w-[410px] p-8 rounded-2xl border border-[#e4e8e4] bg-white shadow-[0_14px_36px_rgba(32,37,33,0.06)]">
          <div className="flex lg:hidden items-center gap-2.5 mb-5 font-[Manrope] text-base font-bold tracking-[2px] text-[#202521]">
            <div className="w-8 h-8 grid place-items-center rounded-lg bg-[#dcff52] text-[#202521] -rotate-3">
              <Dumbbell size={18} strokeWidth={2.5} />
            </div>
            <span>FORGE</span>
          </div>

          <h2 className="font-[Manrope] text-2xl font-bold text-[#202520]">Welcome back</h2>
          <p className="mt-1.5 mb-6 text-[13px] text-[#757e75]">
            Sign in to access your FORGE admin dashboard.
          </p>

          {error && (
            <div className="mb-4 px-3 py-2.5 rounded-lg border border-[#f4cbc2] bg-[#fff0ed] text-[#b2432f] text-xs font-medium" role="alert">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 px-3 py-2.5 rounded-lg border border-[#c9dec9] bg-[#edf6ed] text-[#436e45] text-xs font-medium" role="status">
              {info}
            </div>
          )}

          <form className="grid gap-4" onSubmit={handleSubmit} noValidate>
            <label className="grid gap-1.5">
              <span className="text-xs font-semibold text-[#3d443e]">Email address</span>
              <div className="h-11 flex items-center gap-2.5 px-3 rounded-lg border border-[#dde3de] bg-[#fafbfa] text-[#8c948c] focus-within:border-[#202521] focus-within:bg-white focus-within:text-[#202521] transition-colors">
                <Mail size={16} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@forgegym.io"
                  autoComplete="email"
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-[#202520] outline-none placeholder:text-[#a0a7a0]"
                />
              </div>
            </label>

            <label className="grid gap-1.5">
              <span className="text-xs font-semibold text-[#3d443e]">Password</span>
              <div className="h-11 flex items-center gap-2.5 px-3 rounded-lg border border-[#dde3de] bg-[#fafbfa] text-[#8c948c] focus-within:border-[#202521] focus-within:bg-white focus-within:text-[#202521] transition-colors">
                <Lock size={16} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-[#202520] outline-none placeholder:text-[#a0a7a0]"
                />
                <button
                  type="button"
                  className="p-1 text-[#8c948c] hover:text-[#202521] transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-[#5b635b] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="accent-[#202521] rounded"
                />
                <span>Keep me signed in</span>
              </label>
              <button
                type="button"
                className="text-[#465446] font-semibold hover:underline"
                onClick={() => setInfo('Ask the gym owner to reset your password.')}
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="h-11 mt-1 flex items-center justify-center gap-2 rounded-lg bg-[#202521] text-[#dcff52] text-[13px] font-bold hover:bg-[#2d352e] active:translate-y-px transition-all shadow-sm disabled:opacity-60"
            >
              <span>{busy ? 'Signing in…' : 'Sign in to Dashboard'}</span>
              <ArrowRight size={17} />
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-[#edf0ed] grid gap-2">
            <div className="flex items-center gap-2 text-[#8c948c] text-[11px]">
              <ShieldCheck size={15} />
              <span>Demo accounts. The password is SEED_PASSWORD in server/.env</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {USERS.map((u) => (
                <button
                  key={u.email}
                  type="button"
                  onClick={() => setEmail(u.email)}
                  className={`rounded-lg border px-3 py-2 text-left text-[11.5px] ${email === u.email ? 'border-[#202521] bg-[#fafbfa]' : 'border-[#e4e8e4] hover:bg-[#fafbfa]'}`}
                >
                  <strong className="block text-[#303631]">{u.title}</strong>
                  <span className="text-[#8c948c]">{u.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
