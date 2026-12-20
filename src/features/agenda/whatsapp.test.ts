import { describe, expect, it } from 'vitest'
import { fillTemplate, whatsappLink, whatsappNumber } from './whatsapp'

describe('mensajes de WhatsApp para envío manual', () => {
  const vars = {
    paciente: 'Paciente Demo',
    servicio: 'Servicio demo',
    fecha: 'lunes 21 de diciembre',
    hora: '09:30',
    tecnico: 'Técnico Demo',
    sucursal: 'Sucursal Demo',
    clinica: 'Clínica Demo',
  }
  it('reemplaza los marcadores y conserva los desconocidos', () => {
    expect(fillTemplate('Hola {paciente}, {hora} {otro}', vars)).toBe('Hola Paciente Demo, 09:30 {otro}')
  })
  it('agrega el código de país a números locales', () => {
    expect(whatsappNumber('8888-0001', '505')).toBe('50588880001')
    expect(whatsappNumber('+1 (555) 010-0000', '505')).toBe('15550100000')
    expect(whatsappNumber('505 8888 0001', '505')).toBe('50588880001')
    expect(whatsappNumber('12', '505')).toBeNull()
    expect(whatsappNumber(null, '505')).toBeNull()
  })
  it('genera el enlace wa.me con el texto codificado', () => {
    expect(whatsappLink('8888-0001', '505', 'Hola & adiós')).toBe(
      'https://wa.me/50588880001?text=Hola%20%26%20adi%C3%B3s',
    )
  })
})
