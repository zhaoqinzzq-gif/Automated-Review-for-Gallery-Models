import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function gen3dDataRoot(projectRoot = process.cwd()) {
  const configured = process.env.GEN3D_DATA_ROOT?.trim()
  if (configured) return path.resolve(configured)
  if (process.env.GEN3D_AGENT_MODE === '1') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    return path.join(localAppData, 'Gen3DEvalControl')
  }
  return projectRoot
}

export function defaultModelsDir(projectRoot = process.cwd()) {
  return process.env.GEN3D_DATA_ROOT?.trim() || process.env.GEN3D_AGENT_MODE === '1'
    ? path.join(gen3dDataRoot(projectRoot), 'models')
    : path.join(projectRoot, 'public', 'models')
}

export function gen3dDataDir(projectRoot = process.cwd()) {
  return path.join(gen3dDataRoot(projectRoot), 'data')
}

export function modelStorageSettingsPath(projectRoot = process.cwd()) {
  return path.join(gen3dDataDir(projectRoot), 'model-storage.json')
}
export function gen3dModelsDir(projectRoot = process.cwd()) {
  const file = modelStorageSettingsPath(projectRoot)
  if (!fs.existsSync(file)) return defaultModelsDir(projectRoot)
  try {
    const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (settings.version !== 1 || typeof settings.modelsDirectory !== 'string' || !path.isAbsolute(settings.modelsDirectory)) throw Error('invalid')
    return path.normalize(settings.modelsDirectory)
  } catch { throw Error('模型目录设置无法读取，请检查 model-storage.json；不会切回默认目录覆盖模型。') }
}
