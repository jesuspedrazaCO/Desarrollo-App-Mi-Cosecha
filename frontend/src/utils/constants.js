import { Sprout, Wheat, DollarSign, Home, Tractor, Pin } from 'lucide-react'

export const EXPENSE_CATEGORIES = [
  { value: 'semillas', label: 'Semillas', icon: '🌰' },
  { value: 'fertilizantes', label: 'Fertilizantes', icon: '🧪' },
  { value: 'abonos', label: 'Abonos', icon: '💩' },
  { value: 'herbicidas', label: 'Herbicidas', icon: '🌿' },
  { value: 'fungicidas', label: 'Fungicidas', icon: '🍄' },
  { value: 'insecticidas', label: 'Insecticidas', icon: '🐛' },
  { value: 'herramientas', label: 'Herramientas', icon: '🔧' },
  { value: 'maquinaria', label: 'Maquinaria', icon: '🚜' },
  { value: 'combustible', label: 'Combustible', icon: '⛽' },
  { value: 'transporte', label: 'Transporte', icon: '🚚' },
  { value: 'mano_de_obra', label: 'Mano de obra', icon: '👨‍🌾' },
  { value: 'riego', label: 'Riego', icon: '💧' },
  { value: 'mantenimiento', label: 'Mantenimiento', icon: '🛠️' },
  { value: 'otros', label: 'Otros', icon: '📦' },
]

export const HOUSEHOLD_CATEGORIES = [
  { value: 'agua', label: 'Agua', icon: '💧' },
  { value: 'energia', label: 'Energía', icon: '💡' },
  { value: 'gas', label: 'Gas', icon: '🔥' },
  { value: 'internet', label: 'Internet', icon: '📶' },
  { value: 'telefonia', label: 'Telefonía', icon: '📱' },
  { value: 'mercado', label: 'Mercado', icon: '🛒' },
  { value: 'transporte', label: 'Transporte', icon: '🚗' },
  { value: 'educacion', label: 'Educación', icon: '📚' },
  { value: 'salud', label: 'Salud', icon: '⚕️' },
  { value: 'vivienda', label: 'Vivienda', icon: '🏠' },
  { value: 'entretenimiento', label: 'Entretenimiento', icon: '🎬' },
  { value: 'otros', label: 'Otros', icon: '📦' },
]

export const PAYMENT_METHODS = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'credito', label: 'Crédito' },
  { value: 'otro', label: 'Otro' },
]

export const CROP_STATUS = {
  activo: { label: 'Activo', color: 'green' },
  finalizado: { label: 'Finalizado', color: 'gray' },
  suspendido: { label: 'Suspendido', color: 'amber' },
}

export const INCOME_TYPES = [
  { value: 'venta_cosecha', label: 'Venta de cosecha' },
  { value: 'venta_parcial', label: 'Venta parcial' },
  { value: 'otro', label: 'Otro ingreso' },
]

export const APPLICATION_TYPES = [
  { value: 'fertilizacion', label: 'Fertilización / abono', icon: '🧪' },
  { value: 'fumigacion', label: 'Fumigación', icon: '💦' },
  { value: 'riego', label: 'Riego', icon: '💧' },
  { value: 'otro', label: 'Otro', icon: '📦' },
]

// Sugerencias de unidad para la cantidad de producto aplicado (no es una lista
// cerrada — el campo sigue siendo texto libre, esto solo alimenta el datalist).
export const APPLICATION_UNIT_SUGGESTIONS = ['bultos', 'kg', 'litros', 'ml', 'g', 'unidades']

// Sugerencias de unidad para el volumen del tanque/caneca usado al fumigar/regar.
export const TANK_UNIT_SUGGESTIONS = ['L', 'galones', 'm3']

// Unidades de medida para las listas desplegables (insumos aplicados y cantidad de un gasto).
// "value" es lo que se guarda; los valores coinciden con las sugerencias que ya existían
// (bultos, kg, litros, ml, g, unidades) para que los registros viejos sigan encajando.
export const DEFAULT_UNIT = 'bultos'
export const UNIT_GROUPS = [
  {
    label: 'Peso',
    units: [
      { value: 'kg', label: 'Kilogramos (kg)' },
      { value: 'g', label: 'Gramos (g)' },
      { value: 'lb', label: 'Libras (lb)' },
      { value: 'arrobas', label: 'Arrobas' },
      { value: 'toneladas', label: 'Toneladas (t)' },
    ],
  },
  {
    label: 'Volumen',
    units: [
      { value: 'litros', label: 'Litros (L)' },
      { value: 'ml', label: 'Mililitros (mL)' },
      { value: 'galones', label: 'Galones' },
    ],
  },
  {
    label: 'Empaque y conteo',
    units: [
      { value: 'bultos', label: 'Bultos' },
      { value: 'sacos', label: 'Sacos' },
      { value: 'cajas', label: 'Cajas' },
      { value: 'paquetes', label: 'Paquetes' },
      { value: 'bolsas', label: 'Bolsas' },
      { value: 'frascos', label: 'Frascos' },
      { value: 'rollos', label: 'Rollos' },
      { value: 'unidades', label: 'Unidades' },
      { value: 'metros', label: 'Metros (m)' },
    ],
  },
]

// Volumen de la caneca/tanque (sin título de grupo: son solo tres)
export const TANK_UNIT_GROUPS = [
  {
    units: [
      { value: 'L', label: 'Litros (L)' },
      { value: 'galones', label: 'Galones' },
      { value: 'm3', label: 'Metros cúbicos (m³)' },
    ],
  },
]

// Estos íconos se renderizan dentro de <Badge> (JSX normal), por eso sí
// pueden ser componentes de lucide-react en vez de emoji.
export const EVENT_TYPES = {
  siembra: { label: 'Siembra', icon: Sprout, color: 'green' },
  cosecha: { label: 'Cosecha', icon: Wheat, color: 'accent' },
  pago_pendiente: { label: 'Pago pendiente', icon: DollarSign, color: 'red' },
  servicio_hogar: { label: 'Servicio del hogar', icon: Home, color: 'blue' },
  actividad_agricola: { label: 'Actividad agrícola', icon: Tractor, color: 'green' },
  otro: { label: 'Otro', icon: Pin, color: 'gray' },
}

export const LAND_SIZE_UNITS = [
  { value: 'hectáreas', label: 'Hectáreas' },
  { value: 'metros2', label: 'Metros²' },
  { value: 'cuadras', label: 'Cuadras' },
  { value: 'fanegadas', label: 'Fanegadas' },
]

export const CHART_COLORS = [
  '#2d6f43', '#df7e42', '#5dab74', '#cc6228', '#8fc99e',
  '#a94e1f', '#3d8a56', '#f4c7a3', '#1f462f', '#eba26b',
]