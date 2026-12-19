import { useState } from 'react'
import { LuImage } from 'react-icons/lu'
import { useImageSource } from './useImageUrl.js'

const SIZES = {
  thumb: 'size-10 rounded-md',
  card: 'h-24 w-full rounded-md',
}

// Shows the product image, or a plain placeholder when there is none, it is still loading, or it cannot be loaded.
// The image is display-only: it has no click behaviour, so tapping it can never add the product to a bill.
export default function ProductImage({ product, size = 'thumb' }) {
  const { url, status } = useImageSource(product.image)
  const [failed, setFailed] = useState(null) // the url that failed to load
  const broken = failed === url
  const showImage = url && !broken

  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden border border-slate-200 bg-slate-100 text-slate-400 ${SIZES[size]} ${status === 'loading' ? 'animate-pulse' : ''}`}>
      {showImage ? (
        <img
          src={url}
          alt={product.name}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailed(url)}
        />
      ) : (
        <LuImage aria-hidden className={size === 'thumb' ? 'size-5' : 'size-8'} />
      )}
    </span>
  )
}
