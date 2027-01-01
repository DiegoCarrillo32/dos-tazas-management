import type { RoastAppStock } from '@/types/roastApp'

const lote = (codigo: string, nombre: string) => [{ id: 1, codigo, nombre }]

/** Made-up balances so the screen can be reviewed on a Vercel preview without the key. Remove before merging. */
export const previewSample: RoastAppStock = {
  enabled: true,
  containers: [
    { codigo: 'E-01', gramos: 12400, cafe: 'Tradicional (ejemplo)', lotes: lote('EJEMPLO-TRA', 'Tradicional'), primero: true, de_cliente: false, tostado: { desde: '2026-12-27', hasta: '2026-12-30' }, agtron: 54 },
    { codigo: 'E-02', gramos: 3650, cafe: 'Honey (ejemplo)', lotes: lote('EJEMPLO-HON', 'Honey'), primero: false, de_cliente: false, tostado: { desde: '2026-12-29', hasta: '2026-12-29' }, agtron: 62 },
  ],
  greenLots: [
    { id: 1, codigo: 'EJEMPLO-TRA', nombre: 'Tradicional (ejemplo)', gramos: 60000, de_cliente: false },
    { id: 2, codigo: 'EJEMPLO-HON', nombre: 'Honey (ejemplo)', gramos: 41000, de_cliente: false },
  ],
}
