import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import type { Object3D, Sphere } from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { InspectionCamera } from './issueEvidence.ts'
import { restoreInspectionCamera } from './inspectionCamera.ts'

// One optical baseline for both whole-model viewing and evidence navigation.
// This is the original whole-model viewer's field of view, not the capture camera's.
export const modelViewerFov = 32
export function createModelViewerCamera(aspect = 1) {
  return new PerspectiveCamera(modelViewerFov, Number.isFinite(aspect) && aspect > 0 ? aspect : 1, .001, 100)
}
const validRadius = (sphere: Sphere) => Math.max(sphere.radius, 1e-9)

/** Only hit the model, never its shadow plane or an empty background. */
export function pickViewerSurface(model: Object3D, camera: PerspectiveCamera, ndc = new Vector2()) {
  model.updateWorldMatrix(true, true)
  camera.updateMatrixWorld(true)
  const probe = new Raycaster()
  probe.setFromCamera(ndc, camera)
  return probe.intersectObject(model, true).find(hit => hit.distance > 0 && hit.object.visible)?.point.clone()
}

export function evidenceOrbitTarget(model: Object3D, camera: PerspectiveCamera, sphere: Sphere) {
  for (const [x,y] of [[0,0],[-.2,0],[.2,0],[0,-.2],[0,.2]]) {
    const hit = pickViewerSurface(model, camera, new Vector2(x,y))
    if (hit) return hit
  }
  // A hole/background centre has no surface. Keep the screen-centre ray at model depth,
  // instead of guessing an unrelated surface or using the off-axis optical axis.
  const probe = new Raycaster()
  probe.setFromCamera(new Vector2(), camera)
  const depth = sphere.center.clone().sub(camera.position).dot(probe.ray.direction)
  return probe.ray.at(Math.max(depth, validRadius(sphere)), new Vector3())
}

/** Use saved evidence ONLY to locate a focus point, approach direction and useful distance.
 * The displayed camera is always a fresh whole-model camera; no evidence optics are copied. */
export function browsingCamera(evidenceCamera: PerspectiveCamera, target: Vector3, sphere: Sphere, aspect: number) {
  const radius = validRadius(sphere)
  const camera = createModelViewerCamera(aspect)
  const forward = evidenceCamera.getWorldDirection(new Vector3())
  const depth = Math.max(target.clone().sub(evidenceCamera.position).dot(forward), radius * 1e-6)
  const span = evidenceCamera.getViewSize(depth, new Vector2())
  const viewportAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  const distance = Math.min(radius * 100, Math.max(Math.max(span.y, span.x / viewportAspect) / (2 * Math.tan(modelViewerFov * Math.PI / 360)), radius * 1e-4))
  const outward = evidenceCamera.position.clone().sub(target).normalize()
  if (!outward.lengthSq()) outward.copy(forward).negate()
  camera.position.copy(target).addScaledVector(outward, distance)
  camera.lookAt(target)
  updateBrowsingClipping(camera, target, sphere)
  camera.updateMatrixWorld(true)
  return camera
}

export function updateBrowsingClipping(camera: PerspectiveCamera, target: Vector3, sphere: Sphere) {
  const radius = validRadius(sphere)
  const distance = camera.position.distanceTo(target)
  const centreDistance = camera.position.distanceTo(sphere.center)
  const clearance = Math.max(0, centreDistance - radius)
  const baseNear = Math.min(distance * .005, radius * .005)
  camera.near = Math.max(radius * 1e-6, clearance > radius * 1e-6 ? Math.min(baseNear, clearance * .25) : baseNear)
  camera.far = Math.max(centreDistance + radius * 2, distance + radius * 2, radius * 10, camera.near * 100)
  camera.updateProjectionMatrix()
}

/** UI-only navigation. Whole model and evidence focus use the same camera from frame one. */
export function createViewerNavigation(options: {
  camera: PerspectiveCamera
  controls: OrbitControls
  canvas: HTMLCanvasElement
  model: Object3D
  sphere: Sphere
  aspect: () => number
  onRefocus: () => void
}) {
  const {camera, controls, canvas, model, sphere} = options
  let changing = false
  const configureOrbit = () => {
    const radius = validRadius(sphere)
    controls.minDistance = radius * 1e-5
    controls.maxDistance = radius * 100
    controls.rotateSpeed = .65
    controls.panSpeed = .85
    controls.zoomSpeed = 1
    controls.screenSpacePanning = true
  }
  const onDoubleClick = (event: MouseEvent) => {
    if (!controls.enabled || changing || event.button !== 0) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return
    const ndc = new Vector2((event.clientX-rect.left)/rect.width*2-1, 1-(event.clientY-rect.top)/rect.height*2)
    const target = pickViewerSurface(model, camera, ndc)
    if (!target) return
    event.preventDefault()
    changing = true
    try {
      controls.target.copy(target)
      camera.lookAt(target)
      configureOrbit()
      controls.update()
      updateBrowsingClipping(camera, target, sphere)
      camera.updateMatrixWorld(true)
    } finally { changing = false }
    options.onRefocus()
  }
  canvas.addEventListener('dblclick', onDoubleClick)
  return {
    get changing() { return changing },
    focusEvidence(saved: InspectionCamera) {
      changing = true
      try {
        // Temporary reference only: it is never assigned to the visible renderer/controls.
        const reference = restoreInspectionCamera(saved)
        const target = evidenceOrbitTarget(model, reference, sphere)
        camera.copy(browsingCamera(reference, target, sphere, options.aspect()))
        controls.target.copy(target)
        configureOrbit()
        controls.update()
        updateBrowsingClipping(camera, target, sphere)
        camera.updateMatrixWorld(true)
      } finally { changing = false }
    },
    useWholeModel() {
      configureOrbit()
      updateBrowsingClipping(camera, controls.target, sphere)
    },
    updateClipping() { updateBrowsingClipping(camera, controls.target, sphere) },
    dispose() { canvas.removeEventListener('dblclick', onDoubleClick) },
  }
}
