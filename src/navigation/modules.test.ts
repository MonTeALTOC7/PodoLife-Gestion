import { describe, expect, it } from 'vitest'
import {
  MAIN_SECTIONS,
  MOBILE_TABS,
  MODULES,
  QUICK_ACTIONS,
  SECTIONS,
  groupedModules,
  moduleForPath,
  quickActionHref,
  sectionForPath,
  sectionPath,
} from './modules'

describe('registro de módulos', () => {
  it('conserva los 13 módulos del plan maestro y sus rutas', () => {
    expect(MODULES.map((m) => `${m.label} ${m.path}`)).toEqual([
      'Inicio /',
      'Agenda /agenda',
      'Pacientes /pacientes',
      'Servicios /servicios',
      'Ventas /ventas',
      'Caja /caja',
      'Inventario /inventario',
      'Compras /compras',
      'Gastos /gastos',
      'Personal /personal',
      'Planilla /planilla',
      'Reportes /reportes',
      'Configuración /configuracion',
    ])
  })
  it('tiene rutas y atajos únicos', () => {
    expect(new Set(MODULES.map((m) => m.path)).size).toBe(MODULES.length)
    expect(new Set(MODULES.map((m) => m.hotkey)).size).toBe(MODULES.length)
  })
  it('resuelve el módulo activo por ruta', () => {
    expect(moduleForPath('/')?.id).toBe('inicio')
    expect(moduleForPath('/configuracion/sucursales')?.id).toBe('configuracion')
    expect(moduleForPath('/agendas')).toBeUndefined()
  })
  it('define las acciones rápidas', () => {
    expect(QUICK_ACTIONS.map((a) => a.label)).toEqual([
      'Nueva cita',
      'Cobrar',
      'Nueva compra',
      'Registrar gasto',
      'Entrada de inventario',
    ])
    expect(quickActionHref(QUICK_ACTIONS[0]!)).toBe('/agenda?nuevo=cita')
  })
})

describe('menú simplificado', () => {
  it('muestra seis secciones de trabajo y Configuración aparte', () => {
    expect(MAIN_SECTIONS.map((s) => s.label)).toEqual([
      'Inicio',
      'Agenda',
      'Caja y ventas',
      'Inventario',
      'Personal',
      'Reportes',
    ])
    expect(SECTIONS.at(-1)?.label).toBe('Configuración')
  })
  it('ubica cada módulo en exactamente una sección, sin perder ninguno', () => {
    const all = groupedModules().flatMap((g) => g.modules.map((m) => m.id))
    expect(all.toSorted()).toEqual(MODULES.map((m) => m.id).toSorted())
    for (const m of MODULES) expect(SECTIONS.find((s) => s.modules.includes(m.id))?.id).toBe(m.section)
  })
  it('agrupa las pantallas por tarea', () => {
    const of = (label: string) =>
      groupedModules()
        .find((g) => g.section.label === label)!
        .modules.map((m) => m.label)
    expect(of('Agenda')).toEqual(['Agenda', 'Pacientes', 'Servicios'])
    expect(of('Caja y ventas')).toEqual(['Ventas', 'Caja', 'Gastos'])
    expect(of('Inventario')).toEqual(['Inventario', 'Compras'])
    expect(of('Personal')).toEqual(['Personal', 'Planilla'])
  })
  it('activa la sección correcta en rutas internas', () => {
    expect(sectionForPath('/caja')?.label).toBe('Caja y ventas')
    expect(sectionForPath('/gastos')?.label).toBe('Caja y ventas')
    expect(sectionForPath('/pacientes/abc')?.label).toBe('Agenda')
    expect(sectionForPath('/planilla')?.label).toBe('Personal')
    expect(sectionForPath('/compras')?.label).toBe('Inventario')
    expect(sectionForPath('/configuracion/clinica')?.label).toBe('Configuración')
  })
  it('entra a cada sección por su pantalla más usada', () => {
    expect(SECTIONS.map(sectionPath)).toEqual([
      '/',
      '/agenda',
      '/ventas',
      '/inventario',
      '/personal',
      '/reportes',
      '/configuracion',
    ])
  })
  it('limita la barra del teléfono a Inicio, Agenda, Cobrar y Pacientes (más «Más»)', () => {
    expect(MOBILE_TABS.map((t) => `${t.label} ${t.path}`)).toEqual([
      'Inicio /',
      'Agenda /agenda',
      'Cobrar /ventas',
      'Pacientes /pacientes',
    ])
  })
})
