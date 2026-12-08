import path from 'node:path'
import { build, type Plugin } from 'vite'
/** Dev-only in-memory asset. No model files, credentials, local-control code or data are bundled. */
export function evaluationWorkerDevPlugin(): Plugin {
  return {
    name: 'evaluation-worker-dev-bundle', apply: 'serve',
    configureServer(server) {
      let bundle: Promise<string> | undefined
      const compile = () => bundle ??= build({
        root: server.config.root, configFile: false, envDir: false, publicDir: false, logLevel: 'warn',
        define: {
          'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false',
          'import.meta.env.VITE_LOCAL_AGENT_URL': JSON.stringify(server.config.env.VITE_LOCAL_AGENT_URL || ''),
        },
        build: { write: false, minify: false, sourcemap: false, lib: { entry: path.join(server.config.root, 'src/modelEvaluation.worker.ts'), formats: ['es'], fileName: 'evaluation-worker' }, rolldownOptions: { output: { codeSplitting: false } } },
      }).then(result => {
        const outputs = Array.isArray(result) ? result : [result]
        const chunks = outputs.flatMap(output => {
          if (!('output' in output)) throw new Error('Unexpected worker bundle output')
          return output.output.filter(item => item.type === 'chunk')
        })
        if (chunks.length !== 1 || chunks[0].imports.length) throw new Error('Worker bundle must be self-contained')
        if (new RegExp(['local-control'+'-timing-v1','__local'+'-control','timing-events'+'[.]jsonl'].join('|')).test(chunks[0].code)) throw new Error('Private control must not enter worker bundle')
        return '/* gen3d-evaluation-worker-bundle */\n' + chunks[0].code
      }).catch(error => { bundle = undefined; throw error })
      const invalidate = (file: string) => {
        if (path.relative(server.config.root, file).replaceAll('\\', '/').startsWith('src/')) {
          bundle = undefined
          server.ws.send({ type: 'custom', event: 'gen3d:worker-bundle-invalidated', data: {} })
        }
      }
      server.watcher.on('change', invalidate)
      server.httpServer?.once('close', () => server.watcher.off('change', invalidate))
      server.middlewares.use('/@gen3d/evaluation-worker.js', async (request, response) => {
        if (request.method !== 'GET') { response.statusCode = 405; response.end('GET required'); return }
        try {
          const code = await compile()
          response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
          response.setHeader('Cache-Control', 'no-cache')
          response.end(code)
        } catch (error) { server.config.logger.error(String(error)); response.statusCode = 503; response.end('Worker bundle unavailable') }
      })
    },
  }
}
