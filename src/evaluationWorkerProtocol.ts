import type { AiGalleryJudgeInput, AiGalleryJudgeResult } from './aiGalleryJudge'
export type EvaluationWorkerInput = Omit<AiGalleryJudgeInput, 'onProgress'>
export type ToEvaluationWorker =
  | { type: 'start'; input: EvaluationWorkerInput }
  | { type: 'ping' }
  | { type: 'api-result'; id: number; status?: number; text?: string; error?: string }
export type FromEvaluationWorker =
  | { type: 'ready' }
  | { type: 'runtime-ready' }
  | { type: 'pong' }
  | { type: 'progress'; stage: string; at: number }
  | { type: 'heartbeat' }
  | { type: 'api'; id: number; path: string; body: string }
  | { type: 'api-abort'; id: number }
  | { type: 'result'; result: AiGalleryJudgeResult }
  | { type: 'error'; message: string }
