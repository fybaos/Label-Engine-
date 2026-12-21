import { useState, type FormEvent } from 'react'
import { ArtistAvatar, Button, Empty, ErrorNote, Field, PageHeader } from '../components/ui'
import { useAction } from '../lib/hooks'
import { countryName, countryOptions } from '../lib/places'
import { canAddArtists, managesArtist, RELATIONSHIP_LABELS } from '../lib/roles'
import { db, ok, value } from '../lib/supabase'
import type { Artist, ArtistRelationship } from '../lib/types'
import { useWorkspace } from '../workspace'

export function ArtistsScreen() {
  const { me, artists, links, myLinks, memberName } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const mayAdd = canAddArtists(me.role)

  return (
    <div>
      <PageHeader title="Artists">
        Everyone whose music you work on, you included. Each artist gets their own tasks and approvals now, and releases,
        credits and registrations as Fyba OS grows.
      </PageHeader>

      {mayAdd ? (
        adding ? (
          <AddArtist onDone={() => setAdding(false)} />
        ) : (
          <Button variant="primary" onClick={() => setAdding(true)}>
            Add an artist
          </Button>
        )
      ) : null}

      {artists.length === 0 ? (
        <div className="mt-6">
          <Empty title="No artists yet">
            {mayAdd
              ? 'Start with yourself: most producers are their own first artist. Then add the acts you produce, mix or manage.'
              : 'A label admin or manager will add you to the artists you work on.'}
          </Empty>
        </div>
      ) : (
        <ul className="rows mt-6">
          {artists.map((artist) => {
            const people = links.filter((l) => l.artist_id === artist.id)
            const manages = managesArtist(me.role, artist.id, myLinks)
            return (
              <li key={artist.id} className="py-4">
                <div className="flex items-start gap-3">
                  <ArtistAvatar artist={artist} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{artist.name}</p>
                    <p className="text-sm text-muted">
                      {[artist.home_country ? countryName(artist.home_country) : null, artist.is_label_brand ? 'Label brand' : null]
                        .filter(Boolean)
                        .join(', ') || 'No details yet'}
                    </p>
                    {people.length ? (
                      <p className="mt-1 text-sm text-muted">
                        {people
                          .map(
                            (p) =>
                              `${p.user_id === me.id ? 'You' : memberName(p.user_id)} (${RELATIONSHIP_LABELS[p.relationship].toLowerCase()})`,
                          )
                          .join(', ')}
                      </p>
                    ) : null}
                  </div>
                  {manages ? (
                    <Button
                      variant="ghost"
                      aria-expanded={open === artist.id}
                      onClick={() => setOpen(open === artist.id ? null : artist.id)}
                    >
                      {open === artist.id ? 'Close' : 'Manage'}
                    </Button>
                  ) : null}
                </div>
                {open === artist.id ? <ManageArtist artist={artist} /> : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function AddArtist({ onDone }: { onDone: () => void }) {
  const { org, reload } = useWorkspace()
  const [name, setName] = useState('')
  const [country, setCountry] = useState('')
  const [brand, setBrand] = useState(false)
  const action = useAction()

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      action.setError('Enter the artist or project name.')
      return
    }
    const added = await action.run(async () => {
      value<string>(
        await db().rpc('create_artist', {
          p_org: org.id,
          p_name: name.trim(),
          p_is_label_brand: brand,
          p_home_country: country || null,
        }),
      )
    })
    if (added) {
      reload()
      onDone()
    }
  }

  return (
    <form onSubmit={add} className="grid gap-4 rounded-xl border border-line bg-sunken p-4 sm:grid-cols-2" noValidate>
      <Field label="Artist or project name" className="sm:col-span-2">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
      </Field>
      <Field label="Based in" hint="Helps later with markets, radio and registrations.">
        <select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">Not set</option>
          {countryOptions().map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex items-center gap-3 self-center pt-5 text-sm">
        <input type="checkbox" className="check check-box" checked={brand} onChange={(e) => setBrand(e.target.checked)} />
        This is a label brand or sound, not a person
      </label>
      <div className="sm:col-span-2">
        <ErrorNote message={action.error} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Add artist
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function ManageArtist({ artist }: { artist: Artist }) {
  const { me, members, links, memberName, reload } = useWorkspace()
  const isAdmin = me.role === 'label_admin'
  const [name, setName] = useState(artist.name)
  const [country, setCountry] = useState(artist.home_country ?? '')
  const [brand, setBrand] = useState(artist.is_label_brand)
  const [person, setPerson] = useState('')
  const [relationship, setRelationship] = useState<ArtistRelationship>(isAdmin ? 'self' : 'team')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const details = useAction()
  const access = useAction()
  const people = links.filter((l) => l.artist_id === artist.id)
  const candidates = members.filter((m) => !people.some((p) => p.user_id === m.user_id))
  const relationships: ArtistRelationship[] = isAdmin ? ['self', 'manager', 'team'] : ['team']

  async function saveDetails(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      details.setError('The artist needs a name.')
      return
    }
    const saved = await details.run(async () => {
      ok(
        await db()
          .from('artists')
          .update({ name: name.trim(), home_country: country || null, is_label_brand: brand })
          .eq('id', artist.id),
      )
    })
    if (saved) reload()
  }

  async function grant(event: FormEvent) {
    event.preventDefault()
    if (!person) {
      access.setError('Pick someone from the team.')
      return
    }
    const granted = await access.run(async () => {
      ok(await db().rpc('grant_artist_access', { p_artist: artist.id, p_user: person, p_relationship: relationship }))
    })
    if (granted) {
      setPerson('')
      reload()
    }
  }

  async function revoke(userId: string) {
    const revoked = await access.run(async () => {
      ok(await db().rpc('revoke_artist_access', { p_artist: artist.id, p_user: userId }))
    })
    if (revoked) reload()
  }

  async function remove() {
    const removed = await details.run(async () => {
      ok(await db().from('artists').delete().eq('id', artist.id))
    })
    if (removed) reload()
  }

  return (
    <div className="mt-3 grid gap-5 rounded-xl border border-line bg-sunken p-4 sm:ml-12">
      <form onSubmit={saveDetails} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label="Name" className="sm:col-span-2">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Based in">
          <select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">Not set</option>
            {artist.home_country && !countryOptions().some((c) => c.code === artist.home_country) ? (
              <option value={artist.home_country}>{countryName(artist.home_country)}</option>
            ) : null}
            {countryOptions().map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-3 self-center pt-5 text-sm">
          <input type="checkbox" className="check check-box" checked={brand} onChange={(e) => setBrand(e.target.checked)} />
          Label brand or sound
        </label>
        <div className="sm:col-span-2">
          <ErrorNote message={details.error} />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" variant="quiet" busy={details.busy}>
            Save details
          </Button>
          {isAdmin && !confirmDelete ? (
            <Button variant="danger" className="ml-auto" onClick={() => setConfirmDelete(true)}>
              Delete artist
            </Button>
          ) : null}
        </div>
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <span className="text-sm">
              Delete {artist.name}? Their tasks and approvals stay, without the artist tag. The change history keeps a record.
            </span>
            <Button variant="danger" onClick={() => void remove()} busy={details.busy}>
              Delete {artist.name}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep
            </Button>
          </div>
        ) : null}
      </form>

      <div>
        <h3 className="text-[0.9375rem]">Who works on {artist.name}</h3>
        {people.length ? (
          <ul className="rows mt-2">
            {people.map((p) => {
              const removable = isAdmin || p.relationship === 'team'
              return (
                <li key={p.user_id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 truncate">
                    {p.user_id === me.id ? 'You' : memberName(p.user_id)}{' '}
                    <span className="text-sm text-muted">{RELATIONSHIP_LABELS[p.relationship]}</span>
                  </span>
                  {removable ? (
                    <Button variant="ghost" onClick={() => void revoke(p.user_id)} disabled={access.busy}>
                      Remove
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">Only label admins and compliance can see this artist so far.</p>
        )}
        {candidates.length ? (
          <form onSubmit={grant} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end" noValidate>
            <Field label="Add someone">
              <select className="input" value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Pick a teammate</option>
                {candidates.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.user_id === me.id ? 'Me' : m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="As">
              <select
                className="input"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value as ArtistRelationship)}
              >
                {relationships.map((r) => (
                  <option key={r} value={r}>
                    {RELATIONSHIP_LABELS[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Button type="submit" variant="quiet" busy={access.busy}>
              Give access
            </Button>
          </form>
        ) : null}
        <div className="mt-2">
          <ErrorNote message={access.error} />
        </div>
      </div>
    </div>
  )
}
