import { efficientObservationSchema, type CoveredPart } from './efficientReview.ts'
import type { InspectionFrame } from './autonomousReview.ts'
/** Restrict identifiers to supplied pixels/validated historical coverage; never relax evidence validation. */
export function efficientObservationSchemaForRequest(frames: InspectionFrame[], coverage: CoveredPart[] = []) {
  const current = [...new Set(frames.map(frame => frame.id))]
  if (!current.length || current.some(id => typeof id !== 'string' || !id.trim())) throw new Error('联合观察缺少真实机位编号')
  const previous = coverage.map(part => part.frameId).filter(id => typeof id === 'string' && id.trim())
  const schema = structuredClone(efficientObservationSchema)
  const enumField = (values: string[]) => ({ type: 'string', enum: [...new Set(values)] })
  // Only coverage may retain a previous, already validated frame. Findings and new actions require current pixels.
  schema.properties.coverage.items.properties.frameId = enumField([...current, ...previous])
  schema.properties.findings.items.properties.frameId = enumField(current)
  schema.properties.nextView.items.properties.sourceFrame = enumField(current)
  schema.properties.outlineObservations.items.properties.evidence.items.properties.frameId = enumField(current)
  return schema
}
