import { buildArmatureAudits } from './skinHealthScore.ts'
import { Matrix4 } from 'three'
import type { GLTFLoaderPlugin, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { auditWeightMesh, summarizeSkinWeights, type SkinWeightAudit, type SkinWeightMeshAudit, type WeightInfluence } from './skinWeightAudit.ts'

// beforeRoot runs before GLTFLoader normalizes malformed weights in-place.
export function sourceSkinAuditPlugin(onAudit: (audit: SkinWeightAudit) => void) {
  return (parser: GLTFParser): GLTFLoaderPlugin => ({
    name: 'LOCAL_SOURCE_SKIN_AUDIT',
    async beforeRoot() {
      const meshes: SkinWeightMeshAudit[] = []
      try {
        const json = parser.json
        const parents = new Map<string, string>()
        for (const [parent, node] of (json.nodes ?? []).entries()) for (const child of node.children ?? []) {
          if (parents.has(String(child))) throw Error('节点存在多个父节点')
          parents.set(String(child), String(parent))
        }
        const seeds = new Map<number, { id: string; meshIds: string[]; bones: string[] }>()
        const queue: number[] = [...(json.scenes?.[json.scene ?? 0]?.nodes ?? [])]
        const visited = new Set<number>()
        while (queue.length) {
          const index = queue.pop()!
          if (visited.has(index)) continue
          visited.add(index)
          const node = json.nodes?.[index]
          if (!node) continue
          queue.push(...(node.children ?? []))
          if (node.skin === undefined || node.mesh === undefined) continue
          const skin = json.skins?.[node.skin]
          if (!skin || !Array.isArray(skin.joints)) throw Error('蒙皮节点没有可用的骨骼绑定表')
          if (!seeds.has(node.skin)) seeds.set(node.skin, { id: 'skin-' + node.skin, meshIds: [], bones: skin.joints.map(String) })
          const bindingErrors: string[] = []
          if (!skin.joints.length || new Set(skin.joints).size !== skin.joints.length || skin.joints.some((id: number) => !Number.isInteger(id) || !json.nodes?.[id])) bindingErrors.push('骨骼列表为空、重复或引用无效节点')
          if (skin.inverseBindMatrices !== undefined) {
            const matrixDefinition = json.accessors?.[skin.inverseBindMatrices]
            const matrices = await parser.getDependency('accessor', skin.inverseBindMatrices)
            if (matrixDefinition?.type !== 'MAT4' || matrixDefinition.componentType !== 5126 || matrices.itemSize !== 16 || matrices.count < skin.joints.length || !Array.from(matrices.array as ArrayLike<number>).every(Number.isFinite)) bindingErrors.push('逆绑定矩阵数量或数值无效')
            else for (let i = 0; i < skin.joints.length; i++) {
              const values = Array.from({length:16},(_,component)=>matrices.getComponent(i,component))
              if (new Matrix4().fromArray(values).determinant() === 0) { bindingErrors.push('逆绑定矩阵不可逆'); break }
            }
          }
          for (const [primitiveIndex, primitive] of (json.meshes?.[node.mesh]?.primitives ?? []).entries()) {
            const attr = primitive.attributes ?? {}
            const position = await parser.getDependency('accessor', attr.POSITION)
            const sets = [...new Set(Object.keys(attr).filter(k => /^(WEIGHTS|JOINTS)_\d+$/.test(k)).map(k => Number(k.split('_')[1])))].sort((a,b)=>a-b)
            if (sets.length > 16) throw Error('权重影响组超过本地检查预算')
            const groups = await Promise.all(sets.map(async set => {
              const wi = attr['WEIGHTS_' + set], ji = attr['JOINTS_' + set]
              if (wi === undefined || ji === undefined) return null
              const wd = json.accessors?.[wi], jd = json.accessors?.[ji]
              if (!wd || !jd || wd.type !== 'VEC4' || jd.type !== 'VEC4' || ![5121,5123].includes(jd.componentType) || jd.normalized || ![5126,5121,5123].includes(wd.componentType) || (wd.componentType !== 5126 && wd.normalized !== true)) return null
              const weights = await parser.getDependency('accessor', wi)
              const joints = await parser.getDependency('accessor', ji)
              return weights.itemSize === 4 && joints.itemSize === 4 && weights.count === position.count && joints.count === position.count ? { weights, joints } : null
            }))
            let extraInfluenceSetVertices = 0
            const meshAudit = auditWeightMesh({ id: `node-${index}-primitive-${primitiveIndex}`, source: 'gltf_accessor',
              vertexCount: position.count, jointCount: skin.joints.length, bindingErrors,
              // glTF recommends per-nonzero float tolerance; integer encodings must sum exactly before normalization.
              sumTolerance: values => sets.some(set => json.accessors?.[attr['WEIGHTS_' + set]]?.componentType === 5126) ? Math.max(1, values.filter(v => v.weight > 0).length) * 2e-7 : 1e-12,
              influences(vertex) {
                if (!sets.length || sets[0] !== 0 || groups.some(g => !g)) return null
                const result: WeightInfluence[] = []
                if (groups.some((g, index) => sets[index] > 0 && [0,1,2,3].some(slot => g!.weights.getComponent(vertex, slot) > 0))) extraInfluenceSetVertices++
                for (const g of groups) for (let slot = 0; slot < 4; slot++) result.push({ joint: g!.joints.getComponent(vertex, slot), weight: g!.weights.getComponent(vertex, slot) })
                return result
              },
            })
            meshAudit.extraInfluenceSetVertices = extraInfluenceSetVertices
            meshes.push(meshAudit)
            seeds.get(node.skin)!.meshIds.push(meshAudit.id)
          }
        }
        onAudit(summarizeSkinWeights('gltf_accessor', meshes, undefined, buildArmatureAudits([...seeds.values()], parents)))
      } catch (error) {
        // Preserve loadability and report missing audit explicitly; never call it good/bad.
        onAudit(summarizeSkinWeights('gltf_accessor', meshes, error instanceof Error ? error.message : '源蒙皮数据读取失败'))
      }
    },
  })
}
