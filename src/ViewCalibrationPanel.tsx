import type { InputImageInfo, ViewCalibration } from './viewCalibration'

export type CalibratableModel = {
  fileName?: string
  prompt: string
  frontYaw?: number
  orientationSource?: string
  viewCalibration?: ViewCalibration
  inputImages?: Array<InputImageInfo & { url: string }>
  inputImageUrls?: string[]
  inputImageStatus?: string
  inputImageMessage?: string
}

export function ViewCalibrationPanel({ row }: { row: CalibratableModel }) {
  const images = row.inputImages?.length ? row.inputImages.filter((image) => image.sourceIndex === 0).slice(0, 1) : (row.inputImageUrls || []).slice(0, 1).map((url, index) => ({
    url, file: url.replace(/^\/models\//, ''), sourceIndex: index, originalName: '', view: 'unknown' as const, viewSource: 'unknown' as const,
  })) as Array<InputImageInfo & { url: string }>
  return <section className="view-calibration" aria-label="输入参考图">
    <div className="input-image-strip">
      <div className="input-image-heading"><b>主输入图</b>
        <p>{images.length ? '点击查看原图' : row.inputImageMessage || '暂无可用主输入图'}</p>
      </div>
      {images.map((image) => <figure key={`${image.sourceIndex}-${image.file}`}>
        <a href={image.url} target="_blank" rel="noreferrer" aria-label="查看主输入图"><img src={image.url} alt={`${row.prompt} 主输入图`} loading="lazy" /></a>
        <figcaption title={image.originalName}>主输入图</figcaption>
      </figure>)}
    </div>
  </section>
}
