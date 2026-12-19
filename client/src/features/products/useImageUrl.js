import { useEffect, useState } from 'react'
import { imageStore } from './imageStore.js'

// Turns product image metadata into a URL the browser can show. Files stored locally get a temporary
// object URL, which is revoked when the image changes or the component goes away.
export function useImageUrl(image) {
  const key = image?.key
  const src = image?.src
  const [loaded, setLoaded] = useState({ key: null, url: null })

  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    let url = null
    imageStore.get(key).then((blob) => {
      if (cancelled || !blob) return
      url = URL.createObjectURL(blob)
      setLoaded({ key, url })
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [key])

  if (src) return src
  return key && loaded.key === key ? loaded.url : null
}
