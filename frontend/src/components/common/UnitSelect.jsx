import { forwardRef, Fragment } from 'react'
import Select from './Select'
import { UNIT_GROUPS } from '../../utils/constants'

// Lista desplegable de unidades de medida (kg, g, lb, ml, bultos...).
// "current" es la unidad que tiene el campo ahora: si es una unidad que no está en la lista
// (registros viejos escritos a mano, ej: "cc"), se conserva como opción para no perderla al editar.
const UnitSelect = forwardRef(function UnitSelect({ current, groups = UNIT_GROUPS, ...props }, ref) {
  const known = groups.some((g) => g.units.some((u) => u.value === current))

  return (
    <Select ref={ref} {...props}>
      {current && !known && <option value={current}>{current}</option>}
      {groups.map((g, i) => {
        const options = g.units.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)
        return g.label
          ? <optgroup key={g.label} label={g.label}>{options}</optgroup>
          : <Fragment key={i}>{options}</Fragment>
      })}
    </Select>
  )
})

export default UnitSelect