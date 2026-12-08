import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createAgentPlugins } from './agentPlugins.ts'
import { publicBuildBoundary } from './publicBuildBoundary.ts'
import { evaluationWorkerDevPlugin } from './evaluationWorkerDevPlugin.ts'

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return { server: { watch: { ignored: ['**/data/**', '**/public/models/**', '**/.verification/**', '**/outputs/**', '**/models/**'] } }, publicDir: command === 'build' ? false : 'public', base: env.GARDEN_BASE_PATH || './', worker: { format: 'es' }, plugins: [evaluationWorkerDevPlugin(), publicBuildBoundary(), ...createAgentPlugins(env), react()] }
})

// Public source never registers owner-only instrumentation.
