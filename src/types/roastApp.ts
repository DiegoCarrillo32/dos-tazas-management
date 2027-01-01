/** Shapes returned by the roasting app's /api/ventas routes (the fields we show). */
export interface RoastAppContainer {
  codigo: string
  gramos: number
  cafe: string | null
  lotes: { id: number; codigo: string; nombre: string }[]
  /** Of several containers with the same coffee, the one to use up first. */
  primero: boolean
  de_cliente: boolean
  /** Roast dates, YYYY-MM-DD. */
  tostado: { desde: string; hasta: string } | null
  agtron: number | null
}

export interface RoastAppGreenLot {
  id: number
  codigo: string
  nombre: string
  gramos: number
  de_cliente: boolean
}

export type RoastAppStock =
  | { enabled: false }
  | { enabled: true; containers: RoastAppContainer[]; greenLots: RoastAppGreenLot[] }
