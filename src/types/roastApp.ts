/** Shapes returned by the roasting app's /api/ventas routes (the fields we use). */
export interface RoastAppLotRef {
  id: number
  codigo: string
  nombre: string
}

export interface RoastAppContainer {
  codigo: string
  gramos: number
  cafe: string | null
  /** Only the known lots; empty when none of the coffee is identified. */
  lotes: RoastAppLotRef[]
  /** Part of the coffee is unknown, which `lotes` doesn't show. */
  sin_identificar: boolean
  /** Share of the coffee without a batch, 0 to 100. */
  sin_batch_pct: number
  /** Of several containers with the same coffee, the one to use up first. */
  primero: boolean
  de_cliente: boolean
  /** Roast dates, YYYY-MM-DD. */
  tostado: { desde: string; hasta: string } | null
  agtron: number | null
}

export interface RoastAppGreenLot extends RoastAppLotRef {
  gramos: number
  /** 'ok', or that it's running out. */
  nivel: string
  de_cliente: boolean
}

/** One part of a picked order: what came out of one container. */
export interface RoastAppPickPart {
  id: number
  envase: string
  gramos: number
  bolsas: number | null
  cafe: string | null
  tostado: { desde: string; hasta: string } | null
  batches: { codigo: string; pct: number }[]
}

/** Bags' stickers go on the 4x3 roll, samples' on the round 2x2 one. A person changes it. */
export type StickerRoll = '4x3' | '2x2'

/** Coffee taken out as samples, which isn't in any order. */
export interface RoastAppSample {
  /** Its id as if it were an order. */
  id: string
  partId: number
  date: string
  container: string
  coffee: string | null
  /** All the samples together. */
  grams: number
  bags: number
}

/** One time something of a line was packed; `orders.picking` keeps them all. */
export interface OrderPicking {
  /** Its id in the roasting app. */
  pedido_id: string
  fecha: string
  salidas: RoastAppPickPart[]
}

export type RoastAppStock =
  | { enabled: false }
  | {
      enabled: true
      /** Orders are picked here, and can't be delivered without it. */
      picking: boolean
      containers: RoastAppContainer[]
      greenLots: RoastAppGreenLot[]
      /** Lot code → inventory item id. */
      lotCoffees: Record<string, string>
    }
