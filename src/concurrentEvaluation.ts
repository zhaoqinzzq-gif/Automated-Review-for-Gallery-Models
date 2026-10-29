export type EvaluationBatchProgress = {
  total: number
  completed: number
  failed: number
}

/** Start the whole snapshot without waiting for another model's evaluation to finish. */
export async function runConcurrentEvaluations<T>(
  items: readonly T[],
  evaluate: (item: T) => boolean | Promise<boolean>,
  onProgress: (progress: EvaluationBatchProgress) => void,
): Promise<EvaluationBatchProgress> {
  const snapshot = [...items]
  const progress: EvaluationBatchProgress = { total: snapshot.length, completed: 0, failed: 0 }
  await Promise.allSettled(snapshot.map(async (item) => {
    let succeeded = false
    try {
      succeeded = await evaluate(item)
    } finally {
      progress.completed += 1
      if (!succeeded) progress.failed += 1
      // Send a fresh value; overlapping completions must not overwrite another count.
      onProgress({ ...progress })
    }
  }))
  return { ...progress }
}
