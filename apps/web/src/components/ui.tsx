import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { Artist } from '../lib/types'

/** The mark: an F drawn as level-meter bars. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6.5" style={{ fill: 'var(--primary)' }} />
      <g style={{ fill: 'var(--on-primary)' }}>
        <rect x="7" y="6" width="3.2" height="12" rx="1.6" />
        <rect x="7" y="6" width="10.5" height="3.2" rx="1.6" />
        <rect x="7" y="11.2" width="7.2" height="3.2" rx="1.6" />
      </g>
    </svg>
  )
}

export function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-[-0.01em] ${large ? 'text-xl' : 'text-[0.9375rem]'}`}>
      <Logo size={large ? 30 : 22} />
      Fyba OS
    </span>
  )
}

const ARTIST_COLOURS = ['#3e63dd', '#8e4ec6', '#c2298a', '#0f8a7e', '#0b7fb5', '#5753c6', '#9a6a4f', '#9c3fae']

/** Stable colour per artist (from the id, so renaming keeps the colour). */
export function artistColour(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return ARTIST_COLOURS[hash % ARTIST_COLOURS.length] ?? ARTIST_COLOURS[0]!
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '')
  return letters.join('') || '?'
}

export function ArtistAvatar({ artist, size = 20 }: { artist: Pick<Artist, 'id' | 'name'>; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid flex-none place-content-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42), background: artistColour(artist.id) }}
    >
      {initials(artist.name)}
    </span>
  )
}

export function ArtistChip({ artist, className = '' }: { artist: Pick<Artist, 'id' | 'name'>; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-muted ${className}`}>
      <ArtistAvatar artist={artist} size={18} />
      <span className="truncate">{artist.name}</span>
    </span>
  )
}

export type DotTone = 'red' | 'amber' | 'green' | 'none'

export function Dot({ tone }: { tone: DotTone }) {
  if (tone === 'none') return <span className="dot border border-line-strong" aria-hidden="true" />
  return <span className="dot" aria-hidden="true" style={{ background: `var(--dot-${tone})` }} />
}

type ButtonVariant = 'primary' | 'quiet' | 'danger' | 'ghost'

export function Button({
  variant = 'quiet',
  busy = false,
  className = '',
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`btn btn-${variant} ${className}`}
    >
      {children}
    </button>
  )
}

export function Field({
  label,
  hint,
  className = '',
  children,
}: {
  label: string
  hint?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function ErrorNote({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <p role="alert" className="text-sm text-danger">
      {message}
    </p>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-sm text-ok">
      {children}
    </p>
  )
}

export function PageHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-7">
      <h1 className="text-[1.75rem] md:text-[2rem]">{title}</h1>
      {children ? <div className="mt-1 max-w-[62ch] text-muted">{children}</div> : null}
    </header>
  )
}

export function SectionTitle({ dot, title, count, action }: { dot?: DotTone; title: string; count?: number; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 pb-1">
      {dot ? <Dot tone={dot} /> : null}
      <h2 className="text-[0.9375rem]">{title}</h2>
      {typeof count === 'number' ? <span className="text-sm tabular-nums text-faint">{count}</span> : null}
      {action ? <div className="ml-auto">{action}</div> : null}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl bg-sunken px-5 py-8">
      <p className="font-semibold">{title}</p>
      {children ? <div className="mt-1 max-w-[56ch] text-muted">{children}</div> : null}
    </div>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <p role="status" className="py-6 text-muted">
      {label}…
    </p>
  )
}

export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
      <ArrowLeft size={16} aria-hidden="true" />
      {children}
    </a>
  )
}
