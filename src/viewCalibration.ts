export const inputViewLabels = {
  unknown: '视角待确认', front: '正视', left: '左视', back: '后视', right: '右视',
  front_left: '左前斜视', back_left: '左后斜视', back_right: '右后斜视', front_right: '右前斜视', other: '其他视角',
} as const

export type InputView = keyof typeof inputViewLabels

export type InputImageInfo = {
  file: string
  sourceIndex: number
  originalName: string
  officialIndex?: number
  view: InputView
  viewSource: 'unknown' | 'filename' | 'manual'
}

export type ViewCalibration = {
  frontYaw: number
  imageViews: Record<string, InputView>
  updatedAt: string
}

export function calibratedModelUrl(modelUrl: string, frontYaw: number) {
  const [pathname, search = ''] = modelUrl.split('?')
  const params = new URLSearchParams(search)
  params.set('frontYaw', String(frontYaw))
  return `${pathname}?${params}`
}
