import { describe, expect, it } from 'vitest'
import { MODULES, QUICK_ACTIONS, groupedModules, moduleForPath, quickActionHref } from './modules'

describe('registro de módulos', () => {
  it('incluye los 13 módulos del plan maestro', () => {
    expect(MODULES.map((m) => m.label)).toEqual([
      'Inicio',
      'Agenda',
      'Pacientes',
      'Servicios',
      'Ventas',
      'Caja',
      'Inventario',
      'Compras',
      'Gastos',
      'Personal',
      'Planilla',
      'Reportes',
      'Configuración',
    ])
  })
  it('tiene rutas y atajos únicos', () => {
    expect(new Set(MODULES.map((m) => m.path)).size).toBe(MODULES.length)
    expect(new Set(MODULES.map((m) => m.hotkey)).size).toBe(MODULES.length)
  })
  it('agrupa todos los módulos', () => {
    expect(groupedModules().flatMap((g) => g.modules)).toHaveLength(MODULES.length)
  })
  it('resuelve el módulo activo por ruta', () => {
    expect(moduleForPath('/')?.id).toBe('inicio')
    expect(moduleForPath('/configuracion/sucursales')?.id).toBe('configuracion')
    expect(moduleForPath('/agendas')).toBeUndefined()
  })
  it('define las acciones rápidas del plan', () => {
    expect(QUICK_ACTIONS.map((a) => a.label)).toEqual([
      'Nueva cita',
      'Nuevo cobro',
      'Nueva compra',
      'Nuevo gasto',
      'Entrada de inventario',
    ])
    expect(quickActionHref(QUICK_ACTIONS[0]!)).toBe('/agenda?nuevo=cita')
  })
  it('limita la barra móvil a cuatro módulos más «Más»', () => {
    expect(MODULES.filter((m) => m.mobilePrimary)).toHaveLength(4)
  })
})
