import * as THREE from 'three';

// Streamed meshes belong to web-ifc. The renderer keeps its own vertex and index data.
export function appendIfcMesh(api, modelId, flatMesh, group, budget) {
  for (let index = 0; index < flatMesh.geometries.size(); index++) {
    const placed = flatMesh.geometries.get(index);
    const source = api.GetGeometry(modelId, placed.geometryExpressID);
    try {
      const vertices = api.GetVertexArray(source.GetVertexData(), source.GetVertexDataSize());
      budget.vertices += vertices.length / 6;
      if (budget.vertices > 1500000) throw Error('Model too complex for this browser viewer');
      const positions = new Float32Array(vertices.length / 2);
      const normals = new Float32Array(positions.length);
      for (let start = 0, dest = 0; start < vertices.length; start += 6, dest += 3) {
        positions.set(vertices.subarray(start, start + 3), dest);
        normals.set(vertices.subarray(start + 3, start + 6), dest);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      const indices = api.GetIndexArray(source.GetIndexData(), source.GetIndexDataSize()).slice();
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      const {x, y, z, w} = placed.color;
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(x, y, z), side: THREE.DoubleSide, roughness: .8,
        transparent: w < 1, opacity: Math.max(.3, w),
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.applyMatrix4(new THREE.Matrix4().fromArray(placed.flatTransformation));
      mesh.userData.expressID = flatMesh.expressID;
      group.add(mesh);
    } finally {
      source.delete();
    }
  }
}

export function disposeIfcMeshes(group) {
  group.traverse(mesh => {
    mesh.geometry?.dispose();
    mesh.material?.dispose();
  });
}
