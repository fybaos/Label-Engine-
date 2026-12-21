// A row of shortcuts to the tools that go with a screen.
export function QuickLinks({ label, links }: { label: string; links: { href: string; text: string }[] }) {
  return (
    <nav aria-label={label} className="mb-6 flex flex-wrap gap-2">
      {links.map((l) => (
        <a key={l.href} className="chip" href={l.href}>
          {l.text}
        </a>
      ))}
    </nav>
  )
}
