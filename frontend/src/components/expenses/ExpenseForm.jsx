import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { expenseSchema } from '../../validators/expenseSchema'
import { toInputDate } from '../../utils/formatDate'
import { formatCurrency } from '../../utils/formatCurrency'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, DEFAULT_UNIT } from '../../utils/constants'
import Input from '../common/Input'
import UnitSelect from '../common/UnitSelect'
import Textarea from '../common/Textarea'
import Button from '../common/Button'
import PayerSplit from './PayerSplit'

export default function ExpenseForm({ defaultValues, crops = [], cropId, onSubmit, onCancel, loading }) {
  const { register, handleSubmit, watch, formState: { errors } } = useForm({
    resolver: zodResolver(expenseSchema),
    defaultValues: defaultValues
      ? {
          ...defaultValues,
          date: toInputDate(defaultValues.date),
          // ⚠️ defaultValues.crop puede venir "poblado" como objeto ({_id, name, type})
          // porque el backend hace populate('crop', 'name type') para mostrar el nombre
          // en la lista. El formulario necesita el ID como texto simple, no el objeto.
          crop: cropId || defaultValues.crop?._id || defaultValues.crop || '',
          // Igual que crop: fundedByCrop también llega poblado si ya tenía valor.
          fundedByCrop: defaultValues.fundedByCrop?._id || defaultValues.fundedByCrop || '',
          // Cantidad y unidad son opcionales: los gastos viejos no las traen
          quantity: defaultValues.quantity > 0 ? defaultValues.quantity : '',
          unit: defaultValues.unit || DEFAULT_UNIT,
        }
      : {
          crop: cropId || '',
          date: toInputDate(new Date()),
          paymentMethod: 'efectivo',
          fundedByCrop: '',
          quantity: '',
          unit: DEFAULT_UNIT,
        },
  })

  // Los aportantes se manejan aparte (no con react-hook-form), porque es una
  // lista dinámica de personas + montos, no un campo simple del formulario.
  const [payers, setPayers] = useState(
    defaultValues?.payers?.map((p) => ({
      contributor: p.contributor?._id || p.contributor,
      amount: p.amount,
    })) || []
  )

  const currentAmount = watch('amount')
  const currentQuantity = watch('quantity')
  const currentUnit = watch('unit')
  const currentCrop = watch('crop')

  // El cultivo del gasto no puede ser, a la vez, su propio "financiador"
  const fundingOptions = crops.filter((c) => c._id !== currentCrop)

  const submitHandler = (data) => {
    const hasQuantity = Number(data.quantity) > 0
    onSubmit({
      ...data,
      quantity: hasQuantity ? Number(data.quantity) : null,
      unit: hasQuantity ? data.unit : '',
      fundedByCrop: data.fundedByCrop || null,
      payers: payers.filter((p) => p.amount > 0),
    })
  }

  return (
    <form onSubmit={handleSubmit(submitHandler)} noValidate className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {!cropId && (
          <div className="sm:col-span-2">
            <label className="block text-[13px] font-semibold text-stone-700 mb-1.5">
              Cultivo <span className="text-accent-500">*</span>
            </label>
            <select
              className="w-full border border-stone-200 rounded-2xl px-4 py-2.5 text-sm bg-white/80 focus:outline-none focus:ring-2 focus:ring-primary-400/40"
              {...register('crop')}
            >
              <option value="">Seleccionar cultivo</option>
              {crops.map(c => <option key={c._id} value={c._id}>{c.name} — {c.type}</option>)}
            </select>
            {errors.crop && <p className="mt-1.5 text-xs text-red-500">{errors.crop.message}</p>}
          </div>
        )}

        {cropId && <input type="hidden" value={cropId} {...register('crop')} />}

        <Input
          label="Fecha" required type="date"
          error={errors.date?.message}
          {...register('date')}
        />

        <div>
          <label className="block text-[13px] font-semibold text-stone-700 mb-1.5">
            Categoría <span className="text-accent-500">*</span>
          </label>
          <select
            className="w-full border border-stone-200 rounded-2xl px-4 py-2.5 text-sm bg-white/80 focus:outline-none focus:ring-2 focus:ring-primary-400/40"
            {...register('category')}
          >
            <option value="">Seleccionar categoría</option>
            {EXPENSE_CATEGORIES.map(c => (
              <option key={c.value} value={c.value}>{c.icon} {c.label}</option>
            ))}
          </select>
          {errors.category && <p className="mt-1.5 text-xs text-red-500">{errors.category.message}</p>}
        </div>

        <Input
          label="Descripción" required
          placeholder="Ej: Compra de abono NPK"
          error={errors.description?.message}
          className="sm:col-span-2"
          {...register('description')}
        />

        <Input
          label="Cantidad (opcional)" type="number" min="0" step="any" inputMode="decimal"
          placeholder="Ej: 3"
          hint="Cuántas unidades compraste, ej: 3 bultos, 2 kilos"
          error={errors.quantity?.message}
          {...register('quantity')}
        />

        <UnitSelect
          label="Unidad"
          current={currentUnit}
          error={errors.unit?.message}
          {...register('unit')}
        />

        <Input
          label="Valor ($)" required type="number" min="0" step="1"
          placeholder="0"
          error={errors.amount?.message}
          {...register('amount')}
        />

        <div>
          <label className="block text-[13px] font-semibold text-stone-700 mb-1.5">Método de pago</label>
          <select
            className="w-full border border-stone-200 rounded-2xl px-4 py-2.5 text-sm bg-white/80 focus:outline-none focus:ring-2 focus:ring-primary-400/40"
            {...register('paymentMethod')}
          >
            {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>

        {Number(currentQuantity) > 0 && Number(currentAmount) > 0 && (
          <p className="sm:col-span-2 -mt-2 text-xs text-emerald-300">
            ≈ {formatCurrency(Number(currentAmount) / Number(currentQuantity))} c/u
          </p>
        )}

        {fundingOptions.length > 0 && (
          <div className="sm:col-span-2">
            <label className="block text-[13px] font-semibold text-stone-700 mb-1.5">
              ¿Pagado con plata de otro cultivo? <span className="text-stone-400 font-normal">(opcional)</span>
            </label>
            <select
              className="w-full border border-stone-200 rounded-2xl px-4 py-2.5 text-sm bg-white/80 focus:outline-none focus:ring-2 focus:ring-primary-400/40"
              {...register('fundedByCrop')}
            >
              <option value="">No — plata de este mismo cultivo</option>
              {fundingOptions.map(c => <option key={c._id} value={c._id}>{c.name} — {c.type}</option>)}
            </select>
            <p className="mt-1.5 text-xs text-stone-400">
              Úsalo cuando el gasto se pagó con el ingreso de otra cosecha, para que quede claro de dónde salió la plata.
            </p>
          </div>
        )}

        <PayerSplit payers={payers} onChange={setPayers} totalAmount={currentAmount} />

        <Textarea
          label="Observaciones"
          placeholder="Notas adicionales..."
          rows={2}
          className="sm:col-span-2"
          {...register('observations')}
        />
      </div>

      <div className="flex gap-3 justify-end pt-2 border-t border-stone-100">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>
        <Button type="submit" loading={loading}>
          {defaultValues ? 'Guardar cambios' : 'Registrar gasto'}
        </Button>
      </div>
    </form>
  )
}