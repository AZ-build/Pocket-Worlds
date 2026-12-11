import * as THREE from 'three';

/**
 * WindowCamera — the heart of the illusion.
 *
 * The phone screen is treated as a physical window (a rectangle at z = 0,
 * width × height in world units). The viewer's eye sits in front of it at
 * (eye.x, eye.y, eye.z). We build an *off-axis* (asymmetric) frustum whose
 * edges always pass exactly through the window's four corners.
 *
 * Result: the window frame never moves on screen, the world behind it stays
 * spatially fixed, and moving the eye reveals more of one side of the room —
 * exactly like looking through a real window. Because the room's opening is
 * the same size as the window, you can never see "outside" the room.
 */
export class WindowCamera {
  constructor({ height = 16, eyeDistance = 36, near = 0.5, far = 200 } = {}) {
    this.camera = new THREE.PerspectiveCamera(30, 1, near, far);
    this.windowHeight = height;
    this.windowWidth = height * 0.5;
    this.eyeDistance = eyeDistance;
    this.eye = new THREE.Vector3(0, 0, eyeDistance);
    this.near = near;
    this.far = far;
  }

  setAspect(aspect) {
    this.windowWidth = this.windowHeight * aspect;
    this.camera.aspect = aspect;
  }

  /** offset: {x, y} eye offset in world units, relative to window centre. */
  setEyeOffset(x, y, zScale = 1) {
    this.eye.set(x, y, this.eyeDistance * zScale);
    this.update();
  }

  update() {
    const cam = this.camera;
    const e = this.eye;
    const hw = this.windowWidth / 2;
    const hh = this.windowHeight / 2;
    const n = this.near;
    const s = n / e.z;
    const left = (-hw - e.x) * s;
    const right = (hw - e.x) * s;
    const top = (hh - e.y) * s;
    const bottom = (-hh - e.y) * s;
    cam.position.copy(e);
    cam.quaternion.identity(); // always looks straight through the glass
    cam.updateMatrixWorld(true);
    cam.projectionMatrix.makePerspective(left, right, top, bottom, n, this.far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  /**
   * Convert a screen point (normalised device coords, -1..1) into a ray from
   * the eye through the glass. Returns { origin, dir, glassPoint }.
   */
  rayFromNDC(nx, ny, target = {}) {
    const gp = new THREE.Vector3(nx * this.windowWidth / 2, ny * this.windowHeight / 2, 0);
    const dir = gp.clone().sub(this.eye).normalize();
    target.origin = this.eye.clone();
    target.dir = dir;
    target.glassPoint = gp;
    return target;
  }
}
