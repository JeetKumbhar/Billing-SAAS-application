import { useEffect, useRef, useState } from 'react'
import { LuCamera, LuImage, LuTrash2, LuUpload } from 'react-icons/lu'
import Button from '../../components/Button.jsx'
import { ACCEPT, MAX_IMAGE_BYTES, validateImageFile } from './productImage.js'
import { useImageUrl } from './useImageUrl.js'

const canTakePhoto = () => {
  try {
    return globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
  } catch {
    return false
  }
}

// Controlled by ProductForm. `value` is { file } for a new choice, { removed: true } after Remove, or null for no change.
export default function ProductImageField({ image, value, onChange }) {
  const [error, setError] = useState('')
  const [pickedUrl, setPickedUrl] = useState(null)
  const pick = useRef(null)
  const camera = useRef(null)
  const savedUrl = useImageUrl(value ? null : image)

  // The preview of a newly chosen file is a temporary object URL. Revoke it when it is replaced or the form closes.
  useEffect(() => {
    if (!value?.file) return undefined
    const url = URL.createObjectURL(value.file)
    setPickedUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [value?.file])

  const shown = value?.file ? pickedUrl : value?.removed ? null : savedUrl
  const hasImage = value?.file || (!value?.removed && image)
  const name = value?.file?.name ?? image?.name

  const choose = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = await validateImageFile(file)
    setError(problem ?? '')
    if (!problem) onChange({ file })
  }
  const remove = () => {
    setError('')
    onChange(image ? { removed: true } : null)
  }

  return (
    <div className="sm:col-span-2">
      <p id="product-image-label" className="mb-1 text-sm font-medium">Product image <span className="font-normal text-slate-500">(optional)</span></p>
      <div className="flex items-center gap-3">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-300 bg-slate-50 text-slate-400">
          {shown ? <img src={shown} alt="Product image preview" className="size-full object-cover" /> : <LuImage className="size-8" aria-hidden />}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" aria-describedby="product-image-hint" onClick={() => pick.current.click()}>
              <LuUpload aria-hidden />{hasImage ? 'Replace image' : 'Choose image'}
            </Button>
            {canTakePhoto() && <Button variant="secondary" size="sm" onClick={() => camera.current.click()}><LuCamera aria-hidden />Take photo</Button>}
            {hasImage && <Button variant="ghost" size="sm" onClick={remove}><LuTrash2 aria-hidden />Remove image</Button>}
          </div>
          {name && hasImage && <p className="truncate text-xs text-slate-600">{name}{value?.file && ' (not saved yet)'}</p>}
          <p id="product-image-hint" className="text-xs text-slate-500">JPEG, PNG or WebP, up to {MAX_IMAGE_BYTES / 1024 / 1024} MB. Kept only in this browser for the demo.</p>
        </div>
      </div>
      <input ref={pick} type="file" accept={ACCEPT} onChange={choose} className="sr-only" tabIndex={-1} aria-labelledby="product-image-label" />
      <input ref={camera} type="file" accept="image/*" capture="environment" onChange={choose} className="sr-only" tabIndex={-1} aria-labelledby="product-image-label" />
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  )
}
