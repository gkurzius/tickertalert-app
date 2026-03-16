import { Suspense } from 'react'
import { supabase } from '@/lib/supabase'
import { CITIES } from '@/lib/cities'
import CityFilter from '@/components/CityFilter'
import TabSwitcher from '@/components/TabSwitcher'
import EventsSection from '@/components/EventsSection'
import type { Event } from '@/types'

const PAGE_SIZE = 48

interface HomePageProps {
  searchParams: { city?: string; tab?: string; search?: string; page?: string }
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const citySlug = searchParams.city ?? null
  const activeTab = searchParams.tab === 'upcoming' ? 'upcoming' : 'onsale'
  const search = searchParams.search?.trim() ?? ''
  const currentPage = Math.max(1, parseInt(searchParams.page ?? '1', 10))
  const offset = (currentPage - 1) * PAGE_SIZE

  const now = new Date().toISOString()
  const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  const cityMatch = citySlug ? CITIES.find((c) => c.slug === citySlug) : null
  const cityNames: string[] = cityMatch
    ? cityMatch.city === 'New York'
      ? [cityMatch.city, 'New York City', 'NYC']
      : [cityMatch.city]
    : []

  let events: Event[] = []
  let totalCount = 0

  if (search) {
    const escaped = search.replace(/[%_]/g, (c) => `\\${c}`)
    let query = supabase
      .from('events')
      .select('*')
      .or(`artist_name.ilike.%${escaped}%,venue_name.ilike.%${escaped}%`)
      .gte('event_date', now)
      .order('event_date', { ascending: true })
      .limit(200)

    if (cityMatch) query = query.in('venue_city', cityNames)

    const { data, error } = await query
    events = error ? [] : (data ?? [])
    totalCount = events.length
  } else if (activeTab === 'onsale') {
    let query = supabase
      .from('events')
      .select('*', { count: 'exact' })
      .not('onsale_datetime', 'is', null)
      .gte('onsale_datetime', now)
      .lte('onsale_datetime', sevenDaysFromNow)
      .order('onsale_datetime', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)

    if (cityMatch) query = query.in('venue_city', cityNames)

    const { data, error, count } = await query
    events = error ? [] : (data ?? [])
    totalCount = count ?? 0
  } else {
    let query = supabase
      .from('events')
      .select('*', { count: 'exact' })
      .gte('event_date', now)
      .order('event_date', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)

    if (cityMatch) query = query.in('venue_city', cityNames)

    const { data, error, count } = await query
    events = error ? [] : (data ?? [])
    totalCount = count ?? 0
  }

  const emptyMessage =
    activeTab === 'onsale'
      ? cityMatch
        ? `No ticket drops this week for ${cityMatch.display_name} — check back soon.`
        : 'No ticket drops this week — check back soon.'
      : cityMatch
        ? `No concerts found for ${cityMatch.display_name} yet — check back soon.`
        : 'No concerts found yet — check back soon.'

  const countLabel = search
    ? `${totalCount} result${totalCount === 1 ? '' : 's'} for "${search}"${cityMatch ? ` in ${cityMatch.display_name}` : ''}`
    : totalCount > 0
      ? `${totalCount} ${activeTab === 'onsale' ? 'drop' : 'upcoming show'}${totalCount === 1 ? '' : 's'}${cityMatch ? ` in ${cityMatch.display_name}` : ''}`
      : ''

  return (
    <div className="space-y-6">
      <section className="text-center py-12">
        <h1
          className="font-display font-extrabold uppercase text-5xl sm:text-6xl lg:text-7xl mb-4 leading-none"
          style={{ color: '#ffffff' }}
        >
          New concerts just announced{' '}
          <span style={{ color: '#FFE500' }}>in your city</span>
        </h1>
        <p
          className="font-body font-light text-lg sm:text-xl max-w-2xl mx-auto"
          style={{ color: '#60A5FA' }}
        >
          Never be the last to know. TicketAlert surfaces newly announced shows the moment they appear.
        </p>
      </section>

      <Suspense fallback={null}>
        <TabSwitcher activeTab={activeTab} />
      </Suspense>

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <p className="font-body font-light text-sm" style={{ color: '#60A5FA' }}>
          {countLabel}
        </p>
        <Suspense fallback={null}>
          <CityFilter />
        </Suspense>
      </div>

      <EventsSection
        events={events}
        activeTab={activeTab}
        cityName={cityMatch?.city}
        emptyMessage={emptyMessage}
        searchValue={search}
        currentPage={currentPage}
        totalCount={totalCount}
        pageSize={PAGE_SIZE}
      />
    </div>
  )
}
