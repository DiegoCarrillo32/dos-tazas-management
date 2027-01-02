import type { RecurringFrequency, UserSettingsRecord } from "@/types"
import type { DictionaryKey } from "@/i18n/dictionaries"

type CurrencySettings = Pick<UserSettingsRecord, "currency_symbol"> | null | undefined

/**
 * Format a money amount using the business' configured currency symbol.
 * Centralises what used to be ad-hoc `settings?.currency_symbol || '$'` +
 * `.toFixed(2)` calls (and a hardcoded es-CR/CRC Intl formatter) scattered
 * across the B2B, partner and team modules.
 */
export function formatCurrency(
  amount: number | string | null | undefined,
  settings?: CurrencySettings
): string {
  const symbol = settings?.currency_symbol || "$"
  const value = Number(amount ?? 0)
  const safe = Number.isFinite(value) ? value : 0
  return `${symbol}${safe.toLocaleString(undefined, {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

const crcFormatter = new Intl.NumberFormat("es-CR", {
  style: "currency",
  currency: "CRC",
  maximumFractionDigits: 0,
})

/**
 * Format a Costa Rican colón amount. Roasting-service pricing is intrinsically
 * CRC (it comes from the roasting calculator config, not the business' display
 * currency), so it keeps its own formatter — centralised here so the b2b,
 * partner and detail-modal roasting views stay in sync.
 */
export function formatCRC(amount: number | string | null | undefined): string {
  const value = Number(amount ?? 0)
  return crcFormatter.format(Number.isFinite(value) ? value : 0)
}

/** Format a gram quantity as kilograms, e.g. 1500 -> "1.50 kg". */
export function formatKg(grams: number | null | undefined): string {
  const value = Number(grams ?? 0)
  const safe = Number.isFinite(value) ? value : 0
  return `${(safe / 1000).toFixed(2)} kg`
}

/** An order's bags, e.g. "3 × 1 kg" or "1 × 250 g". */
export function formatBags(order: { amount_grams: number; bag_count?: number | null }): string {
  const bags = order.bag_count || 1
  const grams = Math.round(order.amount_grams / bags)
  return `${bags} × ${formatWeight(grams)}`
}

/** Grams as people say them: 250 -> "250 g", 1500 -> "1.5 kg". */
export function formatWeight(grams: number): string {
  return grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`
}

type Translate = (key: DictionaryKey) => string

/**
 * Human-readable description of a standing order's cadence, e.g.
 * "Weekly · monday" or "Monthly · first monday".
 *
 * Replaces the `WEEKDAYS[day_of_week] + "s"` string that the b2b and partner
 * views each hardcoded — that read as "monthly (Mondays)" for monthly
 * templates, which is not what the schedule means.
 */
export function formatRecurringSchedule(
  frequency: RecurringFrequency,
  dayOfWeek: number,
  t: Translate
): string {
  const dayKey = `weekday_${Math.min(Math.max(dayOfWeek ?? 0, 0), 6)}` as DictionaryKey
  const day = t(dayKey)

  const frequencyLabel =
    frequency === 'biweekly'
      ? t('freq_biweekly')
      : frequency === 'monthly'
        ? t('freq_monthly')
        : t('freq_weekly')

  const dayLabel =
    frequency === 'monthly' ? t('sched_first_weekday').replace('{day}', day) : day

  return `${frequencyLabel} · ${dayLabel}`
}

// Plain YYYY-MM-DD dates: going through Date would shift them a day in Costa Rica.
const formatDay = (day: string) => day.split('-').reverse().join('/')

/** Roast dates of a container, which may hold several batches. */
export function formatRoastDates(roasted: { desde: string; hasta: string } | null): string {
  if (!roasted) return '—'
  return roasted.desde === roasted.hasta
    ? formatDay(roasted.hasta)
    : `${formatDay(roasted.desde)} – ${formatDay(roasted.hasta)}`
}

/** Lower case without accents, so searching "avita" finds "Ávita". */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}
