import renditions from '@/content/adventure-renditions.json';
import { photoDimensions, photoSrcSet } from '@/themes/shared/photos';

interface Props {
  src: string;
  alt: string;
  sizes: string;
  className: string;
  loading?: 'lazy' | 'eager';
}

const sizesByPath: Record<string, { width: number; height: number; small: number } | undefined> = renditions;

/** Only the reviewed JPEGs have matching AVIF renditions. Existing WebP photos keep their srcset. */
export function AdventurePhotoImage({ src, alt, sizes, className, loading = 'lazy' }: Props) {
  const size = Object.hasOwn(sizesByPath, src) ? sizesByPath[src] : undefined;
  const original = photoDimensions(src);
  const variants = (format: 'jpg' | 'avif') => {
    if (!size) return undefined;
    const widths = size.small === size.width ? [size.width] : [size.small, size.width];
    return widths.map((width) => src.replace(/-\d+\.jpg$/, `-${width}.${format}`) + ` ${width}w`).join(', ');
  };
  const image = (
    // eslint-disable-next-line @next/next/no-img-element -- pre-encoded responsive photographs
    <img
      className={className}
      src={src}
      srcSet={variants('jpg') ?? photoSrcSet(src)}
      sizes={sizes}
      alt={alt}
      width={size?.width ?? original?.[0]}
      height={size?.height ?? original?.[1]}
      loading={loading}
      decoding="async"
    />
  );
  if (!size) return image;
  return (
    <picture>
      <source type="image/avif" srcSet={variants('avif')} sizes={sizes} />
      {image}
    </picture>
  );
}
