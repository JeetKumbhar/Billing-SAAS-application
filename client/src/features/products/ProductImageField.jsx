import { useEffect, useRef, useState } from 'react'
import { LuCamera, LuImage, LuTrash2, LuUpload } from 'react-icons/lu'
import Button from '../../components/Button.jsx'
import { ACCEPT, MAX_IMAGE_BYTES, validateImageFile } from './productImage.js'
import { useImageSource } from './useImageUrl.js'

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
  const [announce, setAnnounce] = useState('')
  const [brokenUrl, setBrokenUrl] = useState(null)
  const saved = useImageSource(value ? null : image)
  const savedUrl = saved.url

  // The preview of a newly chosen file is a temporary object URL. Revoke it when it is replaced or the form closes.
  useEffect(() => {
    if (!value?.file) return undefined
    const url = URL.createObjectURL(value.file)
    setPickedUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [value?.file])

  const shown = value?.file ? pickedUrl : value?.removed ? null : savedUrl
  const savedProblem = !value && image && (saved.status === 'missing' || (savedUrl && brokenUrl === savedUrl))
  const hasImage = value?.file || (!value?.removed && image)
  const name = value?.file?.name ?? image?.name

  // A file can have the right signature yet still fail to decode. Drop it instead of saving a broken image.
  const pickedFailed = (url) => {
    setBrokenUrl(url)
    if (url === pickedUrl) {
      const message = 'This image could not be displayed. Choose a different file.'
      setError(message)
      setAnnounce(`Image not added. ${message}`)
      onChange(null)
    }
  }
  const choose = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = await validateImageFile(file)
    setError(problem ?? '')
    setAnnounce(problem ? `Image not added. ${problem}` : `Image selected: ${file.name}. Save the product to keep it.`)
    if (!problem) onChange({ file })
  }
  const remove = () => {
    setError('')
    setAnnounce('Image removed. Save the product to keep this change.')
    onChange(image ? { removed: true } : null)
  }

  return (
    <div className="sm:col-span-2">
      <p id="product-image-label" className="mb-1 text-sm font-medium">Product image <span className="font-normal text-slate-500">(optional)</span></p>
      <div className="flex items-center gap-3">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-300 bg-slate-50 text-slate-400">
          {shown && brokenUrl !== shown ? <img src={shown} alt="Product image preview" className="size-full object-cover" onError={() => pickedFailed(shown)} /> : <LuImage className="size-8" aria-hidden />}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" aria-describedby="product-image-hint" aria-label={hasImage ? `Replace image${name ? ` (current file: ${name})` : ''}` : undefined} onClick={() => pick.current.click()}>
              <LuUpload aria-hidden />{hasImage ? 'Replace image' : 'Choose image'}
            </Button>
            {canTakePhoto() && <Button variant="secondary" size="sm" onClick={() => camera.current.click()}><LuCamera aria-hidden />Take photo</Button>}
            {hasImage && <Button variant="ghost" size="sm" onClick={remove}><LuTrash2 aria-hidden />Remove image</Button>}
          </div>
          {name && hasImage && <p className="truncate text-xs text-slate-600">{name}{value?.file && ' (not saved yet)'}</p>}
          <p id="product-image-hint" className="text-xs text-slate-500">JPEG, PNG or WebP, up to {MAX_IMAGE_BYTES / 1024 / 1024} MB. Kept only in this browser for the demo.</p>
        </div>
      </div>
      <input ref={pick} type="file" accept={ACCEPT} onChange={choose} className="sr-only" tabIndex={-1} aria-labelledby="product-image-label" aria-describedby={error ? 'product-image-error' : 'product-image-hint'} />
      <input ref={camera} type="file" accept="image/*" capture="environment" onChange={choose} className="sr-only" tabIndex={-1} aria-labelledby="product-image-label" aria-describedby={error ? 'product-image-error' : 'product-image-hint'} />
      {savedProblem && !error && <p className="mt-1 text-xs text-amber-700">The saved image could not be loaded. Replace it, or remove it to use the placeholder.</p>}
      {error && <p id="product-image-error" role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
      <p role="status" className="sr-only">{announce}</p>
    </div>
  )
}
