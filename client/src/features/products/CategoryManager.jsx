import { useState } from 'react'
import Badge from '../../components/Badge.jsx'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { useToast } from '../../components/toastContext.js'
import { demoStore, useDemoData } from '../../data/store.js'
import { deleteCategory, productCount, saveCategory, setCategoryActive } from './catalog.js'

export default function CategoryManager() {
  const data = useDemoData()
  const showToast = useToast()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null) // { id, name }
  const [removing, setRemoving] = useState(null) // { id, moveTo }
  const [error, setError] = useState({})

  const apply = (result, message) => {
    if (result.errors) {
      setError(result.errors)
      return false
    }
    demoStore.update(() => result.data)
    setError({})
    showToast(message, 'success')
    return true
  }

  const add = (event) => {
    event.preventDefault()
    setEditing(null)
    if (apply(saveCategory(data, { name }), 'Category added')) setName('')
  }

  const rename = (event) => {
    event.preventDefault()
    if (apply(saveCategory(data, editing), 'Category renamed')) setEditing(null)
  }

  return (
    <div>
      <form noValidate onSubmit={add} className="mb-3 flex items-start gap-2">
        <Field label="New category" className="flex-1" value={name} onChange={(e) => setName(e.target.value)} error={editing ? undefined : error.name} />
        <Button type="submit" className="mt-6">Add</Button>
      </form>

      <ul className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto">
        {data.categories.map((category) => {
          const count = productCount(data, category.id)
          if (editing?.id === category.id) {
            return (
              <li key={category.id} className="py-2">
                <form noValidate onSubmit={rename} className="flex items-start gap-2">
                  <Field label="Rename category" autoFocus className="flex-1" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} error={error.name} />
                  <Button type="submit" size="sm" className="mt-7">Save</Button>
                  <Button variant="secondary" size="sm" className="mt-7" onClick={() => { setEditing(null); setError({}) }}>Cancel</Button>
                </form>
              </li>
            )
          }
          return (
            <li key={category.id} className="py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{category.name}</span>
                <span className="text-xs text-slate-500">{count} products</span>
                {!category.active && <Badge tone="amber">Inactive</Badge>}
                <span className="ml-auto flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => { setEditing({ id: category.id, name: category.name }); setRemoving(null); setError({}) }}>Rename</Button>
                  <Button variant="ghost" size="sm" onClick={() => apply(setCategoryActive(data, category.id, !category.active), category.active ? 'Category deactivated' : 'Category activated')}>
                    {category.active ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setRemoving({ id: category.id, moveTo: '' }); setError({}) }}>Delete</Button>
                </span>
              </div>
              {removing?.id === category.id && (
                <div className="mt-2 rounded-lg bg-red-50 p-3">
                  {count > 0 ? (
                    <Field as="select" label={`Move ${count} products to`} value={removing.moveTo} error={error.moveTo} onChange={(e) => { setRemoving({ ...removing, moveTo: e.target.value }); setError({}) }}>
                      <option value="">Choose…</option>
                      {data.categories.filter((c) => c.active && c.id !== category.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Field>
                  ) : (
                    <p className="text-sm">Delete this empty category?</p>
                  )}
                  <div className="mt-2 flex justify-end gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setRemoving(null)}>Cancel</Button>
                    <Button variant="danger" size="sm" onClick={() => apply(deleteCategory(data, category.id, removing.moveTo), 'Category deleted') && setRemoving(null)}>
                      Delete category
                    </Button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
