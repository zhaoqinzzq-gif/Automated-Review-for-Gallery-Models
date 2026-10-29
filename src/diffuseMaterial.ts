import { MeshPhongMaterial, MeshStandardMaterial, MeshPhysicalMaterial } from 'three'
import type { Material } from 'three'

export function hasOnlyBaseColorTexture(material: Material) {
  const textureSlots = Object.entries(material).filter(([, value]) => value?.isTexture === true).map(([slot]) => slot)
  return textureSlots.length === 1 && textureSlots[0] === 'map'
}

export function applyMaterialRenderPolicy(material: Material) {
  const hasBaseColor = 'map' in material && !!material.map
  const hasPbrReflectance = material instanceof MeshStandardMaterial && !!material.roughnessMap && !!material.metalnessMap
  if (hasBaseColor && !hasPbrReflectance) disableMaterialHighlights(material)
  return material
}

export function disableMaterialHighlights(material: Material) {
  if (material instanceof MeshPhongMaterial) {
    material.specular.setRGB(0, 0, 0)
    material.reflectivity = 0
  }
  if ('envMapIntensity' in material) material.envMapIntensity = 0
  if (material instanceof MeshStandardMaterial) {
    material.metalness = 0
    if (material instanceof MeshPhysicalMaterial) {
      material.clearcoat = 0
      material.sheen = 0
    }
    const originalCompile = material.onBeforeCompile
    material.onBeforeCompile = function (shader, renderer) {
      originalCompile.call(this, shader, renderer)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight = totalDiffuse + totalEmissiveRadiance;\n#include <opaque_fragment>',
      )
    }
    material.customProgramCacheKey = () => 'gallery-diffuse-only-v1'
  }
  material.needsUpdate = true
  return material
}
