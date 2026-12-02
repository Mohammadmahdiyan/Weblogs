import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react'
import { NoImage } from './NoImage'

type ImageWithFallbackProps = ImgHTMLAttributes<HTMLImageElement> & {
  fallbackClassName?: string
}

/**
 * Shows the site's picture for «no image» when an image URL is missing or fails to load, and, while an image that
 * does exist is still coming, the same picture in its «loading» form (a sweep of light and a spinner). The real image
 * is already requested meanwhile, kept out of sight (1px, transparent, where it will be), and takes the place of the
 * picture the moment it has arrived.
 */
export function ImageWithFallback({
  src,
  alt = '',
  className = '',
  style,
  fallbackClassName = 'aspect-video w-full',
  onError,
  onLoad,
  ...props
}: ImageWithFallbackProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const image = useRef<HTMLImageElement>(null)

  const validSrc = typeof src === 'string' && src.trim().length > 0
  const failed = !validSrc || failedSrc === src

  // An image already in the browser's cache can be complete before React attaches `onLoad`. An SVG without a size of
  // its own reports a width of 0 even when it is shown, so it counts as loaded once it is complete.
  useEffect(() => {
    const element = image.current
    if (!element?.complete) return
    if (element.naturalWidth > 0 || /\.svg(?:[?#]|$)/i.test(element.currentSrc)) setLoadedSrc(String(src))
  }, [src])

  if (failed) {
    return <NoImage className={fallbackClassName} />
  }

  const loading = loadedSrc !== String(src)

  return (
    <>
      {loading && <NoImage loading className={fallbackClassName} />}
      <img
        // Many image hosts (CDNs, image-sharing sites) refuse requests that carry another site's address in the
        // Referer header ("hotlink protection"), which would show the placeholder. Sending no Referer fixes those hosts
        // and also keeps readers' visits private. A caller can still override it.
        referrerPolicy="no-referrer"
        {...props}
        ref={image}
        src={src}
        alt={alt}
        className={className}
        // Not display:none, which would stop a lazy image from ever loading: out of sight, but still where it will be.
        style={
          loading
            ? { ...style, position: 'absolute', width: 1, height: 1, margin: 0, padding: 0, opacity: 0, pointerEvents: 'none' }
            : style
        }
        onLoad={(event) => {
          setLoadedSrc(String(src))
          onLoad?.(event)
        }}
        onError={(event) => {
          console.error('[Image load failed]', {
            src,
            resolvedUrl: event.currentTarget.src,
            page: window.location.href,
          })

          onError?.(event)
          setFailedSrc(String(src))
        }}
      />
    </>
  )
}
