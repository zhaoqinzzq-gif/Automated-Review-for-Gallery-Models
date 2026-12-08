/** Canvas operations used both by the viewer and isolated evaluation workers. */
export function evidenceCanvas(width: number, height: number) {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  return canvas
}
export async function canvasJpeg(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<string> {
  if ('toDataURL' in canvas) return canvas.toDataURL('image/jpeg', quality)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  return 'data:image/jpeg;base64,' + btoa(binary)
}
export async function decodeEvidenceImage(source: string): Promise<ImageBitmap> {
  const response = await fetch(source)
  if (!response.ok) throw new Error('Evidence image cannot be decoded')
  return createImageBitmap(await response.blob())
}
