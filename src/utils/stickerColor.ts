import * as z from 'zod'

/** Roast levels as the roasting app writes them on the sticker. */
export const STICKER_LEVELS = ['Muy claro', 'Claro', 'Medio claro', 'Medio', 'Medio oscuro', 'Oscuro', 'Muy oscuro'] as const

const agtron = z.coerce.number().min(1).max(150)

/** What was written by hand for a sticker. Whatever is missing stays as the roasting app has it. */
export const stickerColorSchema = z.object({ level: z.enum(STICKER_LEVELS).optional(), agtron: agtron.optional() })
export type StickerColor = z.infer<typeof stickerColorSchema>

/** What a sticker will say, and where it comes from (null: nowhere). */
export interface PrintedColor {
  level: string | null
  agtron: number | null
  source: 'batch' | 'perfil' | 'a_mano' | null
}

/** The fields while they are being filled in. */
export interface ColorEdit {
  level?: (typeof STICKER_LEVELS)[number]
  agtron?: string
}

/** Null when the Agtron typed isn't one. */
export function readColor({ level, agtron: typed }: ColorEdit): StickerColor | null {
  if (!typed) return { level }
  const parsed = agtron.safeParse(typed)
  return parsed.success ? { level, agtron: parsed.data } : null
}

/** As the roasting app takes it, both to preview and to print. */
export const colorParams = ({ level, agtron }: StickerColor) => ({
  ...(level !== undefined && { nivel: level }),
  ...(agtron !== undefined && { agtron }),
})
