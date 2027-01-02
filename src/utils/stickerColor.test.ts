import { describe, expect, it } from 'vitest'
import { colorParams, readColor } from './stickerColor'

describe('readColor', () => {
  it('reads what was written and leaves out the rest', () => {
    expect(colorParams(readColor({ level: 'Medio', agtron: '54.5' })!)).toEqual({ nivel: 'Medio', agtron: 54.5 })
    expect(colorParams(readColor({ agtron: '54' })!)).toEqual({ agtron: 54 })
    expect(colorParams(readColor({ level: 'Claro', agtron: '' })!)).toEqual({ nivel: 'Claro' })
    expect(colorParams(readColor({})!)).toEqual({})
  })

  it.each(['0', '151', '-3', 'x'])('refuses %s as an Agtron', (agtron) => {
    expect(readColor({ agtron })).toBeNull()
  })
})
