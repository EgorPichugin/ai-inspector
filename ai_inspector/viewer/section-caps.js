import * as THREE from 'three';

const AXES = ['x', 'y', 'z'];
const EPSILON = 1e-7;

// Intersect a closed triangle mesh with one box face. In each strip between two
// successive contour vertices, even/odd pairs bound solid material. This also
// fills disconnected solids and leaves window/door holes open.
function intersectFace(geometry, vertices, axis, coordinate, sign, bounds) {
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const scanMin = bounds.min[AXES[v]], scanMax = bounds.max[AXES[v]];
  const sample = coordinate + sign * EPSILON;
  const edges = [];
  const levels = new Set([scanMin, scanMax]);
  const indices = geometry.index;
  const count = indices ? indices.count : vertices.length / 3;
  for (let i = 0; i < count; i += 3) {
    const offsets = indices ? [indices.getX(i)*3, indices.getX(i+1)*3, indices.getX(i+2)*3] : [3*i,3*i+3,3*i+6];
    const hits = [];
    for (let j = 0; j < 3; j++) {
      const a = offsets[j], b = offsets[(j+1)%3];
      const da = vertices[a+axis] - sample, db = vertices[b+axis] - sample;
      if ((da < 0) === (db < 0)) continue;
      const t = da / (da - db);
      hits.push([vertices[a+u] + t * (vertices[b+u]-vertices[a+u]),
                 vertices[a+v] + t * (vertices[b+v]-vertices[a+v])]);
    }
    if (hits.length !== 2) continue;
    let [lo, hi] = hits;
    if (lo[1] > hi[1]) [lo, hi] = [hi, lo];
    if (hi[1]-lo[1] < EPSILON || hi[1] <= scanMin || lo[1] >= scanMax) continue;
    edges.push({low:lo[1], high:hi[1], x:lo[0], slope:(hi[0]-lo[0])/(hi[1]-lo[1])});
    levels.add(Math.max(lo[1],scanMin));
    levels.add(Math.min(hi[1],scanMax));
  }
  edges.sort((a,b)=>a.low-b.low);
  const sortedLevels = [...levels].sort((a,b)=>a-b);
  const result = [];
  const at = (edge,height)=>edge.x + (height-edge.low)*edge.slope;
  function vertex(x, y) {
    const point = [0,0,0];
    point[axis] = coordinate; point[u] = x; point[v] = y;
    result.push(...point);
  }
  let nextEdge = 0, active = [];
  for (let i = 1; i < sortedLevels.length; i++) {
    const bottom = sortedLevels[i-1], top = sortedLevels[i];
    if (top-bottom < EPSILON) continue;
    const middle = (bottom+top)/2;
    while (nextEdge < edges.length && edges[nextEdge].low <= middle) active.push(edges[nextEdge++]);
    active = active.filter(edge=>edge.high > middle);
    // An odd number signals an open mesh with no well-defined interior here.
    if (active.length % 2) continue;
    active.sort((a,b)=>at(a,middle)-at(b,middle));
    for (let j = 0; j < active.length; j += 2) {
      const left = active[j], right = active[j+1];
      if (at(right,middle)-at(left,middle) <= EPSILON) continue;
      const bl = at(left,bottom), br = at(right,bottom), tl = at(left,top), tr = at(right,top);
      if (Math.max(br,tr) <= bounds.min[AXES[u]] || Math.min(bl,tl) >= bounds.max[AXES[u]]) continue;
      if (br-bl > EPSILON) { vertex(bl,bottom); vertex(br,bottom); vertex(tr,top); }
      if (tr-tl > EPSILON) { vertex(bl,bottom); vertex(tr,top); vertex(tl,top); }
    }
  }
  return result;
}

export function createSectionCaps(scene) {
  const group = new THREE.Group();
  group.name = 'Section cut faces';
  scene.add(group);
  const cache = new WeakMap();
  const point = new THREE.Vector3();
  function clear() {
    for (const mesh of group.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
    group.clear();
  }
  function update(box, planes, meshes) {
    clear();
    for (const mesh of meshes) {
      if (!mesh.visible || !mesh.geometry?.attributes.position) continue;
      mesh.updateWorldMatrix(true,false);
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      let entry = cache.get(mesh);
      if (entry?.geometry !== geometry || !entry.matrix.equals(mesh.matrixWorld)) {
        entry = {geometry, matrix:mesh.matrixWorld.clone(), bounds:geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)};
        cache.set(mesh,entry);
      }
      if (!box.intersectsBox(entry.bounds)) continue;
      for (const plane of planes) {
        const axis = AXES.findIndex(key=>Math.abs(plane.normal[key]) > .999999);
        if (axis < 0) continue;
        const key = AXES[axis], sign = plane.normal[key], coordinate = -plane.constant/sign;
        if (coordinate <= entry.bounds.min[key]+EPSILON || coordinate >= entry.bounds.max[key]-EPSILON) continue;
        if (!entry.vertices) {
          const position = geometry.attributes.position;
          entry.vertices = new Float64Array(position.count*3);
          for (let i=0; i<position.count; ++i) {
            point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).toArray(entry.vertices,i*3);
          }
        }
        const triangles = intersectFace(geometry,entry.vertices,axis,coordinate,sign,box);
        if (!triangles.length) continue;
        const geometryCap = new THREE.BufferGeometry();
        geometryCap.setAttribute('position',new THREE.Float32BufferAttribute(triangles,3));
        const material = new THREE.MeshBasicMaterial({
          color:mesh.material.color.clone().multiplyScalar(.63), side:THREE.DoubleSide,
          clippingPlanes:planes.filter(other=>other!==plane),
          polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
        });
        const cap = new THREE.Mesh(geometryCap,material);
        cap.userData.expressID = mesh.userData.expressID;
        group.add(cap);
      }
    }
  }
  return {group, update, clear, dispose() { clear(); group.removeFromParent(); }};
}
