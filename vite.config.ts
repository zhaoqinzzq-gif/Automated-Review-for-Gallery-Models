import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createAgentPlugins } from './agentPlugins.ts'
import { publicBuildBoundary } from './publicBuildBoundary.ts'

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return { publicDir: command === 'build' ? false : 'public', base: env.GARDEN_BASE_PATH || './', plugins: [publicBuildBoundary(), ...createAgentPlugins(env), react()] }
})
