/** Limits complete model lifecycles, including persistence, rather than truncating a batch. */
export const evaluationParallelism = 12
export class EvaluationSlots {
  private free: number[]
  private waiting: Array<(lease: { id: number; release: () => void }) => void> = []
  readonly capacity: number
  constructor(capacity = evaluationParallelism) {
    this.capacity = capacity
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('Invalid evaluation capacity')
    this.free = Array.from({ length: capacity }, (_, i) => i + 1)
  }
  acquire(): Promise<{ id: number; release: () => void }> {
    const id = this.free.shift()
    if (id !== undefined) return Promise.resolve(this.lease(id))
    return new Promise(resolve => this.waiting.push(resolve))
  }
  private lease(id: number) {
    let released = false
    return { id, release: () => {
      if (released) return
      released = true
      const next = this.waiting.shift()
      if (next) next(this.lease(id)); else this.free.push(id)
    } }
  }
}
