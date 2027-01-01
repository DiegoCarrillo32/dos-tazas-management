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
  lotes: RoastAppLotRef[]
  /** Of several containers with the same coffee, the one to use up first. */
  primero: boolean
  de_cliente: boolean
  /** Roast dates, YYYY-MM-DD. */
  tostado: { desde: string; hasta: string } | null
  agtron: number | null
}

export interface RoastAppGreenLot extends RoastAppLotRef {
  gramos: number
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

/** Saved in `orders.picking`. */
export interface OrderPicking {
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
