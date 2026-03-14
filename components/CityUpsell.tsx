'use client'

import { useState } from 'react'
import { CITIES } from '@/lib/cities'

interface CityUpsellProps {
  email: string
  onDone: (cityName?: string) => void
}

export default function CityUpsell({ email, onDone }: CityUpsellProps) {
  const [citySlug, setCitySlug] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading'>('idle')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!citySlug) return
    setStatus('loading')

    const city = CITIES.find((c) => c.slug === citySlug)

    try {
      await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, citySlug }),
      })
    } catch {
    }

    onDone(city?.display_name)
  }

  return (
    <div className="mt-6 pt-6 border-t" style={{ borderColor: '#1e3a5f' }}>
      <p className="font-body font-light text-base mb-4" style={{ color: '#ffffff' }}>
        Which city are you in?{' '}
        <span style={{ color: '#60A5FA' }}>Get weekly concert alerts too.</span>
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
        <select
          value={citySlug}
          onChange={(e) => setCitySlug(e.target.value)}
          required
          className="flex-1 font-body font-light text-sm rounded-lg px-4 py-3 border outline-none"
          style={{ backgroundColor: '#0B1120', borderColor: '#1e3a5f', color: citySlug ? '#ffffff' : '#60A5FA' }}
        >
          <option value="" disabled>Select your city...</option>
          {CITIES.map((c) => (
            <option key={c.slug} value={c.slug}>{c.display_name}</option>
          ))}
        </select>
        <button
          type="submit"
          disabled={status === 'loading' || !citySlug}
          className="font-display font-extrabold uppercase text-sm px-6 py-3 rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: '#3B82F6', color: '#ffffff', letterSpacing: '0.08em' }}
        >
          {status === 'loading' ? 'Saving...' : 'Subscribe'}
        </button>
      </form>
      <button
        type="button"
        onClick={() => onDone()}
        className="font-body font-light text-sm mt-3 transition-opacity hover:opacity-80"
        style={{ color: '#60A5FA' }}
      >
        Skip
      </button>
    </div>
  )
}
