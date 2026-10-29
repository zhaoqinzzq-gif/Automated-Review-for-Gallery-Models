import type { Plugin } from 'vite'

/** Keep a build-time privacy boundary without importing owner-specific modules. */
export function publicBuildBoundary(): Plugin {
  const forbiddenText = new RegExp(['__local' + '-control', '本地' + '总控', 'local-control' + '-timing-v1', 'timing-events' + String.raw`\.jsonl`].join('|'))
  return {
    name: 'public-source-privacy-boundary', enforce: 'pre',
    generateBundle(_options, bundle) {
      for (const [name, item] of Object.entries(bundle)) {
        const modules = item.type === 'chunk' ? Object.keys(item.modules) : []
        const text = item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8')
        if (/local-only|local-control|timing-events/i.test(name) || modules.some(m => /[/\\]local-only[/\\]/.test(m)) || forbiddenText.test(text)) this.error('PRIVATE BUILD BLOCKED: owner-only tooling or records would be published')
      }
    },
  }
}
