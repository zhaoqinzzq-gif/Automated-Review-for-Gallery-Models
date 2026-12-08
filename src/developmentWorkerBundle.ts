// Development uses one cached bundle instead of dozens of Vite module requests for every model.
// Production retains Vite's normal emitted worker asset.
let pending: Promise<string> | undefined
const objectUrls = new Set<string>()
let generation = 0
export async function developmentWorkerBundle() {
  if (pending) return pending
  const currentGeneration = generation
  pending = (async () => {
    const response = await fetch('/@gen3d/evaluation-worker.js', { cache: 'no-cache', signal: AbortSignal.timeout(180000) })
    if (!response.ok) throw new Error('独立执行器代码准备失败（HTTP ' + response.status + '）；尚未调用AI')
    const code = await response.text()
    if (!code.startsWith('/* gen3d-evaluation-worker-bundle */')) throw new Error('本地服务尚未启用执行器预打包，请重启本地Demo服务后刷新；尚未调用AI')
    const objectUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    objectUrls.add(objectUrl)
    return objectUrl
  })().catch(error => { if (generation === currentGeneration) pending = undefined; throw error })
  return pending
}
if (import.meta.hot) {
  const invalidate = () => { generation++; pending = undefined }
  import.meta.hot.on('gen3d:worker-bundle-invalidated', invalidate)
  import.meta.hot.dispose(() => {
    import.meta.hot?.off('gen3d:worker-bundle-invalidated', invalidate)
    for (const url of objectUrls) URL.revokeObjectURL(url)
    objectUrls.clear(); invalidate()
  })
}
