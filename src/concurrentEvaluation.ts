import { evaluationParallelism } from './evaluationSlots.ts'
export type EvaluationBatchProgress = { total: number; completed: number; failed: number }
/** Submit the entire immutable snapshot once; replenish the configured complete-model execution slots automatically. */
export async function runConcurrentEvaluations<T>(items: readonly T[], evaluate: (item: T) => boolean | Promise<boolean>, onProgress: (progress: EvaluationBatchProgress) => void): Promise<EvaluationBatchProgress> {
  const snapshot = [...items]
  const progress = { total: snapshot.length, completed: 0, failed: 0 }
  let next = 0
  const consume = async () => {
    while (next < snapshot.length) {
      const item = snapshot[next++]
      let succeeded = false
      try { succeeded = await evaluate(item) } catch { /* Caller retains error details; the queue must continue. */ }
      progress.completed++
      if (!succeeded) progress.failed++
      onProgress({ ...progress })
    }
  }
  await Promise.all(Array.from({ length: Math.min(evaluationParallelism, snapshot.length) }, consume))
  return { ...progress }
}
