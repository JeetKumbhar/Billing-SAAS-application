import { useState } from 'react'
import Button from '../components/Button.jsx'
import Field from '../components/Field.jsx'
import { toISODate } from '../lib/dates.js'
import { useAdminData } from './data/adminStore.js'
import { DURATIONS } from './data/businesses.js'

// onSubmit(form) returns an errors object, or nothing on success. Without `business` this creates one.
export default function BusinessForm({ business, onSubmit, onCancel }) {
  const { plans } = useAdminData()
  const creating = !business
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState(() => ({
    name: business?.name ?? '', type: business?.type ?? '', phone: business?.phone ?? '', email: business?.email ?? '', address: business?.address ?? '',
    ownerName: '', ownerEmail: '', ownerMobile: '',
    planId: plans.find((p) => p.active)?.id ?? '', startDate: toISODate(new Date()), duration: '12', status: 'Pending Activation', subscriptionStatus: 'Trial',
  }))
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) })
  const submit = (event) => {
    event.preventDefault()
    setErrors(onSubmit(form) ?? {})
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Business</legend>
        <Field label="Business name" required error={errors.name} {...bind('name')} />
        <div>
          <Field label="Business type" required list="business-types" error={errors.type} {...bind('type')} />
          <datalist id="business-types">{['Building Materials', 'Hardware', 'General Store', 'Electrical', 'Paint Shop', 'Stationery'].map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <Field label="Phone" required type="tel" error={errors.phone} {...bind('phone')} />
        <Field label="Email (optional)" type="email" error={errors.email} {...bind('email')} />
        <Field label="Address (optional)" className="sm:col-span-2" {...bind('address')} />
      </fieldset>

      {creating && (
        <>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Initial owner</legend>
            <Field label="Owner name" required error={errors.ownerName} {...bind('ownerName')} />
            <Field label="Owner mobile" required type="tel" error={errors.ownerMobile} {...bind('ownerMobile')} />
            <Field label="Owner email" required type="email" className="sm:col-span-2" error={errors.ownerEmail} {...bind('ownerEmail')} />
          </fieldset>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Subscription and status</legend>
            <Field as="select" label="Plan" required error={errors.planId} {...bind('planId')}>
              {plans.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Field>
            <Field as="select" label="Subscription starts as" {...bind('subscriptionStatus')}><option>Trial</option><option>Active</option></Field>
            <Field label="Start date" required type="date" error={errors.startDate} {...bind('startDate')} />
            <Field as="select" label="Duration" error={errors.duration} {...bind('duration')}>{DURATIONS.map((m) => <option key={m} value={m}>{m} {m === 1 ? 'month' : 'months'}</option>)}</Field>
            <Field as="select" label="Initial business status" className="sm:col-span-2" hint="Business status and subscription status are independent." {...bind('status')}>
              <option>Pending Activation</option><option>Active</option>
            </Field>
          </fieldset>
        </>
      )}

      <p className="text-xs text-slate-500">Demo only. No email is sent and no real login is created.</p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit">{creating ? 'Create Business' : 'Save changes'}</Button>
      </div>
    </form>
  )
}
