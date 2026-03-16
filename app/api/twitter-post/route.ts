import { NextRequest, NextResponse } from 'next/server'
import { isAuthorized } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getResend } from '@/lib/resend'
import { CITIES } from '@/lib/cities'

export const maxDuration = 60

const MAX_DRAFTS_PER_DAY = 5

const logoSvg = `<svg width="44" height="36" viewBox="0 0 44 36" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="6" width="42" height="24" rx="3" fill="#FFE500"/>
  <path d="M13 6 L13 30" stroke="#0B1120" stroke-width="2" stroke-dasharray="3 3"/>
  <path d="M31 6 L31 30" stroke="#0B1120" stroke-width="2" stroke-dasharray="3 3"/>
  <circle cx="22" cy="18" r="9" fill="#0B1120"/>
  <circle cx="22" cy="18" r="7" fill="#0f1829" stroke="#FFE500" stroke-width="1"/>
  <line x1="22" y1="18" x2="22" y2="13" stroke="#FFE500" stroke-width="1.5" stroke-linecap="round"/>
  <line x1="22" y1="18" x2="26" y2="18" stroke="#FFE500" stroke-width="1.5" stroke-linecap="round"/>
  <circle cx="22" cy="18" r="1" fill="#FFE500"/>
  <path d="M18 2 L18 6" stroke="#FFE500" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M26 2 L26 6" stroke="#FFE500" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M18 30 L18 34" stroke="#FFE500" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M26 30 L26 34" stroke="#FFE500" stroke-width="2.5" stroke-linecap="round"/>
</svg>`

function getCitySlug(venueCity: string | null): string | null {
  if (!venueCity) return null
  const normalizedCity = venueCity.toLowerCase().trim()
  const match = CITIES.find(
    (c) =>
      c.city.toLowerCase() === normalizedCity ||
      c.slug === normalizedCity ||
      (normalizedCity === 'new york city' && c.slug === 'new-york')
  )
  return match?.slug ?? null
}

function toArtistSlug(artistName: string): string {
  return artistName
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function formatOnSaleDateTime(dateStr: string | null): string {
  if (!dateStr) return 'soon'
  const date = new Date(dateStr)
  const day = date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/New_York' })
  const time = date
    .toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'America/New_York',
    })
    .toLowerCase()
    .replace(':00', '')
  return `${day} at ${time} ET`
}

function formatDateLabel(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  })
}

interface DraftEvent {
  id: string
  artist_name: string | null
  venue_city: string | null
  venue_state: string | null
  onsale_datetime: string | null
  price_range_min: number | null
  genre: string | null
  ticketing_url: string | null
}

async function checkGoogleTrending(artistName: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://trends.google.com/trends/api/dailytrends?hl=en-US&tz=-300&geo=US&ns=15`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000) }
    )
    if (!res.ok) return false
    const text = await res.text()
    const jsonStr = text.replace(/^\)\]\}'/, '').trim()
    const data = JSON.parse(jsonStr)
    const trends: string[] = []
    const trendingDays = data?.default?.trendingSearchesDays ?? []
    for (const day of trendingDays) {
      for (const search of day.trendingSearches ?? []) {
        trends.push((search.title?.query ?? '').toLowerCase())
        for (const related of search.relatedQueries ?? []) {
          trends.push((related.query ?? '').toLowerCase())
        }
      }
    }
    const nameLower = artistName.toLowerCase()
    return trends.some((t) => t.includes(nameLower) || nameLower.includes(t.split(' ')[0]))
  } catch {
    return false
  }
}

function buildTweetText(
  event: DraftEvent,
  citySlug: string | null,
  isTrending: boolean
): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://ticketalert.co'
  const artist = event.artist_name ?? 'An artist'
  const artistSlug = artist !== 'An artist' ? toArtistSlug(artist) : null
  const artistUrl = artistSlug ? `${siteUrl}/artist/${artistSlug}-tickets` : citySlug ? `${siteUrl}/${citySlug}` : siteUrl
  const onSale = formatOnSaleDateTime(event.onsale_datetime)
  const city = event.venue_city ?? 'a city'

  const cityHashtag = city.replace(/\s+/g, '').replace(/[^a-zA-Z0-9]/g, '')
  const artistHashtag = artist.replace(/\s+/g, '').replace(/[^a-zA-Z0-9]/g, '')
  const genreHashtag = event.genre
    ? event.genre.replace(/\s+/g, '').replace(/[^a-zA-Z0-9]/g, '')
    : null

  const callToActions = [
    'get there before it sells out',
    'these won\'t last long',
    'don\'t pay StubHub prices',
    'grab them before resellers do',
    'set your alarm',
    'you\'ve been warned',
    'your move',
    'don\'t sleep on this one',
  ]
  const cta = callToActions[Math.floor(Math.random() * callToActions.length)]

  const trendingPrefix = isTrending ? '🔥 Trending\n' : ''
  let tweet = `${trendingPrefix}${artist} just announced ${city} 🔥\nTickets drop ${onSale} — ${cta}\n→ ${artistUrl}\n#concerts #${cityHashtag}`
  if (genreHashtag) tweet += ` #${genreHashtag}`
  tweet += ` #${artistHashtag}`

  return tweet
}

interface TweetDraft {
  tweetText: string
  charCount: number
  intentUrl: string
  artist: string
  city: string
  onSale: string
  isTrending: boolean
  eventId: string
}

async function runDraftGeneration(): Promise<{
  sent: boolean
  drafts: number
  message: string
  error?: string
}> {
  const now = new Date()
  const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)

  const { data: events, error: eventsError } = await supabase
    .from('events')
    .select('id, artist_name, venue_city, venue_state, onsale_datetime, price_range_min, genre, ticketing_url')
    .or('twitter_posted.is.null,twitter_posted.eq.false')
    .not('onsale_datetime', 'is', null)
    .gte('onsale_datetime', now.toISOString())
    .lte('onsale_datetime', sevenDaysFromNow.toISOString())
    .order('price_range_min', { ascending: false })
    .limit(20)

  if (eventsError) {
    console.error('[twitter-post] Failed to query events:', eventsError.message)
    return { sent: false, drafts: 0, message: eventsError.message, error: eventsError.message }
  }

  if (!events || events.length === 0) {
    console.log('[twitter-post] No eligible events for drafts')
    return { sent: false, drafts: 0, message: 'No eligible events' }
  }

  const trendingChecks = await Promise.all(
    events.map(async (e) => ({
      id: e.id,
      trending: e.artist_name ? await checkGoogleTrending(e.artist_name) : false,
    }))
  )
  const trendingMap = Object.fromEntries(trendingChecks.map((t) => [t.id, t.trending]))

  const sorted = [...events].sort((a, b) => {
    const aTrend = trendingMap[a.id] ? 1 : 0
    const bTrend = trendingMap[b.id] ? 1 : 0
    if (bTrend !== aTrend) return bTrend - aTrend
    return (b.price_range_min ?? 0) - (a.price_range_min ?? 0)
  })

  const selected = sorted.slice(0, MAX_DRAFTS_PER_DAY)

  const drafts: TweetDraft[] = selected.map((event) => {
    const citySlug = getCitySlug(event.venue_city)
    const isTrending = trendingMap[event.id] ?? false
    const tweetText = buildTweetText(event, citySlug, isTrending)
    return {
      tweetText,
      charCount: tweetText.length,
      intentUrl: `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}`,
      artist: event.artist_name ?? 'Unknown',
      city: event.venue_city ?? 'Unknown',
      onSale: formatOnSaleDateTime(event.onsale_datetime),
      isTrending,
      eventId: event.id,
    }
  })

  const dateLabel = formatDateLabel()
  const emailHtml = buildDraftEmailHtml(drafts, dateLabel)

  try {
    const resend = getResend()
    const fromEmail = process.env.RESEND_FROM_EMAIL ?? 'alerts@ticketalert.co'
    await resend.emails.send({
      from: fromEmail,
      to: 'gkurzius@gmail.com',
      subject: `🎟️ Today's Tweet Drafts — ${dateLabel}`,
      html: emailHtml,
    })
    console.log(`[twitter-post] Draft email sent with ${drafts.length} tweet drafts`)
  } catch (err) {
    console.error('[twitter-post] Failed to send draft email:', err)
    return { sent: false, drafts: drafts.length, message: 'Failed to send email', error: String(err) }
  }

  const eventIds = selected.map((e) => e.id)
  const { error: updateError } = await supabase
    .from('events')
    .update({ twitter_posted: true })
    .in('id', eventIds)

  if (updateError) {
    console.error('[twitter-post] Failed to mark events as posted:', updateError.message)
  }

  const message = `Twitter draft email sent: ${drafts.length} drafts generated`
  console.log(`[twitter-post] ${message}`)
  return { sent: true, drafts: drafts.length, message }
}

function buildDraftEmailHtml(drafts: TweetDraft[], dateLabel: string): string {
  const year = new Date().getFullYear()

  const draftRows = drafts
    .map(
      (draft, i) => `
    <tr>
      <td style="padding:24px 0;border-bottom:1px solid #1e3a5f;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
          <span style="color:#FFE500;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.15em;">Draft ${i + 1}</span>
          ${draft.isTrending ? '<span style="color:#f97316;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;margin-left:8px;">🔥 Trending</span>' : ''}
          <span style="color:#64748b;font-size:11px;margin-left:auto;">${draft.charCount} / 280 chars</span>
        </div>
        <div style="background-color:#0f1829;border:1px solid #1e3a5f;border-radius:8px;padding:16px;margin-bottom:12px;">
          <pre style="color:#ffffff;font-size:14px;font-family:monospace;white-space:pre-wrap;word-break:break-word;margin:0;line-height:1.6;">${escapeHtml(draft.tweetText)}</pre>
        </div>
        <div style="display:flex;gap:16px;align-items:center;">
          <a href="${draft.intentUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:10px 20px;background-color:#FFE500;color:#0a0a0a;font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;text-decoration:none;border-radius:6px;">Post to X →</a>
          <div>
            <div style="color:#94a3b8;font-size:12px;line-height:1.5;">${escapeHtml(draft.artist)} · ${escapeHtml(draft.city)}</div>
            <div style="color:#64748b;font-size:12px;">On Sale: ${escapeHtml(draft.onSale)}</div>
          </div>
        </div>
      </td>
    </tr>
  `
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Today's Tweet Drafts — ${escapeHtml(dateLabel)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B1120;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B1120;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

          <!-- Header -->
          <tr>
            <td style="padding:32px 32px 24px;background-color:#0B1120;border-bottom:1px solid #1e3a5f;">
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">${logoSvg}</td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:24px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;line-height:1;">
                      <span style="color:#ffffff;">Ticket</span><span style="color:#FFE500;">Alert</span>
                    </div>
                    <div style="color:#60A5FA;font-size:11px;letter-spacing:0.2em;text-transform:uppercase;margin-top:4px;font-weight:300;">Never miss a drop</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Title -->
          <tr>
            <td style="padding:28px 32px 8px;background-color:#0f1829;border-left:1px solid #1e3a5f;border-right:1px solid #1e3a5f;">
              <h1 style="color:#ffffff;font-size:22px;font-weight:800;text-transform:uppercase;margin:0 0 6px;letter-spacing:0.04em;">🎟️ Today's Tweet Drafts</h1>
              <p style="color:#94a3b8;font-size:13px;font-weight:300;margin:0;">${escapeHtml(dateLabel)} &mdash; ${drafts.length} draft${drafts.length !== 1 ? 's' : ''} ready to post</p>
            </td>
          </tr>

          <!-- Drafts -->
          <tr>
            <td style="padding:0 32px 32px;background-color:#0f1829;border-left:1px solid #1e3a5f;border-right:1px solid #1e3a5f;">
              <table width="100%" cellpadding="0" cellspacing="0">
                ${draftRows}
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:24px 32px;background-color:#0B1120;border:1px solid #1e3a5f;border-top:1px solid #1e3a5f;text-align:center;">
              <p style="color:#64748b;font-size:12px;font-weight:300;margin:0;line-height:1.6;">
                &copy; ${year} TicketAlert &mdash; Internal tweet draft digest
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const result = await runDraftGeneration()
  return NextResponse.json(result)
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const result = await runDraftGeneration()
  return NextResponse.json(result)
}
