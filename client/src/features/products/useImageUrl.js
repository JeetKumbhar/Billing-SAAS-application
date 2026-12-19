import { useEffect, useState } from 'react'
import { imageStore } from './imageStore.js'

// Turns product image metadata into something the browser can show.
// A bundled demo asset ({ src }) is used as is. A file stored in the browser ({ key }) gets a temporary
// object URL, which is revoked when the image changes or the component goes away.
// status: 'none' (no image), 'loading', 'ready' or 'missing' (the stored file could not be found).
export function useImageSource(image) {
  const key = image?.key
  const src = image?.src
  const [loaded, setLoaded] = useState({ key: null, url: null })

  useEffect(() => {
    if (!key || src) return undefined
    let cancelled = false
    let url = null
    imageStore.get(key).then((blob) => {
      if (cancelled) return
      if (blob) url = URL.createObjectURL(blob)
      setLoaded({ key, url })
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [key, src])

  if (src) return { url: src, status: 'ready' }
  if (!key) return { url: null, status: 'none' }
  if (loaded.key !== key) return { url: null, status: 'loading' }
  return loaded.url ? { url: loaded.url, status: 'ready' } : { url: null, status: 'missing' }
}

export const useImageUrl = (image) => useImageSource(image).url
