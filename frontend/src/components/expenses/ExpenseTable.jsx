import { formatDate } from '../../utils/formatDate'
import { formatCurrency } from '../../utils/formatCurrency'
import { EXPENSE_CATEGORIES } from '../../utils/constants'
import Table from '../common/Table'
import Badge from '../common/Badge'
import Button from '../common/Button'

// Texto de quién pagó el gasto. Con una sola persona solo el nombre; con varias, nombre y monto.
// Los gastos sin aportantes (o con un aportante borrado) simplemente no muestran esta línea.
const payersLabel = (payers = []) => {
  const list = payers
    .filter((p) => p?.contributor?.name)
    .map((p) => ({ name: p.contributor.name, amount: Number(p.amount) || 0 }))
  if (!list.length) return ''
  if (list.length === 1) return list[0].name
  return list.map((p) => `${p.name} (${formatCurrency(p.amount)})`).join(' · ')
}

// Cantidad comprada (ej: "3 bultos"). Los gastos sin cantidad no muestran esta línea.
const quantityLabel = (e) => {
  if (!(e.quantity > 0)) return ''
  const qty = Number(e.quantity).toLocaleString('es-CO', { maximumFractionDigits: 2 })
  const price = e.unitPrice > 0 ? ` · ${formatCurrency(e.unitPrice)} c/u` : ''
  return `📦 ${qty} ${e.unit || ''}${price}`.trim()
}

export default function ExpenseTable({ expenses, loading, onEdit, onDelete }) {
  const getCategoryInfo = (key) =>
    EXPENSE_CATEGORIES.find(c => c.value === key) || { label: key, icon: '📦' }

  const columns = [
    {
      key: 'date', label: 'Fecha',
      render: (e) => <span className="text-white/65 text-sm">{formatDate(e.date)}</span>,
    },
    {
      key: 'category', label: 'Categoría',
      render: (e) => {
        const cat = getCategoryInfo(e.category)
        return (
          <div className="flex items-center gap-1.5">
            <span>{cat.icon}</span>
            <span className="text-sm font-medium text-white/80">{cat.label}</span>
          </div>
        )
      },
    },
    {
      key: 'description', label: 'Descripción',
      render: (e) => (
        <div>
          <span className="text-sm text-white/80 line-clamp-1">{e.description}</span>
          {quantityLabel(e) && (
            <div className="text-[11px] text-white/55 mt-0.5">{quantityLabel(e)}</div>
          )}
          {e.paymentStatus === 'pendiente' && (
            <div className="mt-0.5"><Badge color="amber">⏳ Por pagar{e.supplier ? ` · ${e.supplier}` : ''}</Badge></div>
          )}
          {payersLabel(e.payers) && (
            <div className="text-[11px] text-primary-300 mt-0.5 line-clamp-2">
              👤 Pagó: {payersLabel(e.payers)}
            </div>
          )}
          {e.fundedByCrop && (
            <div className="text-[11px] text-amber-300/90 mt-0.5">
              💸 Pagado con plata de: {e.fundedByCrop.name}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'amount', label: 'Valor',
      render: (e) => <span className="text-sm font-bold text-orange-300">{formatCurrency(e.amount)}</span>,
    },
    {
      key: 'paymentMethod', label: 'Pago',
      render: (e) => <Badge color="gray">{e.paymentStatus === 'pendiente' ? 'pendiente' : e.paymentMethod}</Badge>,
    },
    // Editar y borrar solo aparecen si la página los permite (los lectores no los reciben)
    ...(onEdit || onDelete ? [{
      key: 'actions', label: '',
      render: (e) => (
        <div className="flex gap-1 justify-end">
          {onEdit && <Button size="sm" variant="ghost" onClick={() => onEdit(e)}>✏️</Button>}
          {onDelete && <Button size="sm" variant="ghost" onClick={() => onDelete(e)}>🗑️</Button>}
        </div>
      ),
    }] : []),
  ]

  return (
    <Table
      columns={columns}
      data={expenses}
      loading={loading}
      emptyMessage="No hay gastos registrados"
      emptyIcon="💰"
    />
  )
}