import * as THREE from 'three';
import {
 IFCBUILDINGSTOREY, IFCSPACE, IFCRELAGGREGATES, IFCWALL, IFCWALLSTANDARDCASE, IFCWINDOW, IFCDOOR,
 IFCRELSPACEBOUNDARY, IFCRELCONTAINEDINSPATIALSTRUCTURE, IFCRELREFERENCEDINSPATIALSTRUCTURE,
 IFCRELASSOCIATESDOCUMENT, IFCDOCUMENTREFERENCE, IFCSLAB,
} from 'web-ifc';

const floorTypes = new Set([IFCWALL, IFCWALLSTANDARDCASE, IFCWINDOW, IFCDOOR]);

// Include the exterior faces of the enclosing walls without following a shared
// wall or floor slab all the way into the neighbouring room.
export function initialRoomSection(room, model, typeOf) {
 const box = room.box.clone();
 const center = box.getCenter(new THREE.Vector3());
 const margin = .08;
 const section = box.clone().expandByVector(new THREE.Vector3(.25, .16, .25));
 for (const mesh of model.children) {
  const id = mesh.userData.expressID;
  const type = typeOf(id);
  if (type !== IFCWALL && type !== IFCWALLSTANDARDCASE && type !== IFCSLAB) continue;
  const part = new THREE.Box3().setFromObject(mesh);
  if (type === IFCSLAB) {
   if (center.x < part.min.x || center.x > part.max.x || center.z < part.min.z || center.z > part.max.z) continue;
   if (Math.abs(part.max.y - box.min.y) < .04)
    section.min.y = Math.min(section.min.y, part.min.y - .025);
   // Stop just below the underside of the next storey's floor. Its lower face
   // otherwise covers the entire room when looking down into the box.
   if (Math.abs(part.min.y - box.max.y) < .17)
    section.max.y = Math.min(section.max.y, part.min.y - .004);
   continue;
  }
  if (room.explicit && !room.members.has(id)) continue;
  if (center.y <= part.min.y || center.y >= part.max.y) continue;
  const alongX = part.max.x - part.min.x > part.max.z - part.min.z;
  const axis = alongX ? 'z' : 'x', span = alongX ? 'x' : 'z';
  if (center[span] < part.min[span] || center[span] > part.max[span]) continue;
  for (const side of ['min', 'max']) {
   const edge = box[side][axis];
   if (edge < part.min[axis] - .025 || edge > part.max[axis] + .025) continue;
   section[side][axis] = side === 'min' ? Math.min(section.min[axis], part.min[axis] - margin)
    : Math.max(section.max[axis], part.max[axis] + margin);
  }
 }
 return section;
}

function ids(api, model, type, inherited=false) {
 const list = api.GetLineIDsWithType(model, type, inherited);
 return Array.from({length:list.size()}, (_, index) => list.get(index));
}

function spaceBounds(api, model, id) {
 const flat = api.GetFlatMesh(model, id);
 const box = new THREE.Box3();
 const point = new THREE.Vector3();
 try {
  for (let index = 0; index < flat.geometries.size(); index++) {
   const placed = flat.geometries.get(index);
   const transform = new THREE.Matrix4().fromArray(placed.flatTransformation);
   const geometry = api.GetGeometry(model, placed.geometryExpressID);
   try {
    const vertices = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
    for (let i=0; i<vertices.length; i+=6) box.expandByPoint(point.fromArray(vertices,i).applyMatrix4(transform));
   } finally { geometry.delete(); }
  }
 } finally { flat.delete?.(); }
 return box.isEmpty() ? null : box;
}

export function readIfcSpaces(api, model) {
 const storeys = new Map(ids(api,model,IFCBUILDINGSTOREY).map(id => {
  const line = api.GetLine(model,id,false);
  return [id,{name:line.Name?.value || String(id), elevation:line.Elevation?.value, spaces:[], drawings:[], members:new Set()}];
 }));
 const children = new Map();
 const addChildren=(id,refs)=>{
  if(!children.has(id))children.set(id,new Set());
  for(const ref of refs||[])children.get(id).add(ref.value);
 };
 const spaces = new Set(ids(api,model,IFCSPACE));
 const memberships = new Map([...spaces].map(id=>[id,{boundaries:new Set(),contents:new Set()}]));
 for (const id of ids(api,model,IFCRELSPACEBOUNDARY,true)) {
  const relation = api.GetLine(model,id,false);
  const element = relation.RelatedBuildingElement?.value;
  if (element !== undefined) memberships.get(relation.RelatingSpace?.value)?.boundaries.add(element);
 }
 for (const type of [IFCRELCONTAINEDINSPATIALSTRUCTURE,IFCRELREFERENCEDINSPATIALSTRUCTURE]) {
  for (const id of ids(api,model,type)) {
   const relation = api.GetLine(model,id,false);
   addChildren(relation.RelatingStructure?.value,relation.RelatedElements);
   const room = memberships.get(relation.RelatingStructure?.value);
   if (room) for (const element of relation.RelatedElements || []) room.contents.add(element.value);
  }
 }
 for (const id of ids(api,model,IFCRELASSOCIATESDOCUMENT)) {
  const relation = api.GetLine(model,id,false);
  const targets = (relation.RelatedObjects || []).map(item=>storeys.get(item.value)).filter(Boolean);
  if (!targets.length || !relation.RelatingDocument) continue;
  const document = api.GetLine(model,relation.RelatingDocument.value,false);
  const name = document?.Location?.value;
  if (document?.type===IFCDOCUMENTREFERENCE && typeof name==='string' && /^[^/\\:]+\.pdf$/i.test(name)) {
   for (const target of targets) if (!target.drawings.includes(name)) target.drawings.push(name);
  }
 }
 const parent = new Map();
 for (const id of ids(api,model,IFCRELAGGREGATES)) {
  const relation = api.GetLine(model,id,false);
  addChildren(relation.RelatingObject?.value,relation.RelatedObjects);
  if (!storeys.has(relation.RelatingObject?.value) && !spaces.has(relation.RelatingObject?.value)) continue;
  for (const child of relation.RelatedObjects || []) parent.set(child.value,relation.RelatingObject.value);
 }
 for(const [id,storey] of storeys){
  const pending=[...(children.get(id)||[])];
  while(pending.length){
   const element=pending.pop();
   if(storey.members.has(element)||storeys.has(element))continue;
   storey.members.add(element);
   for(const child of children.get(element)||[])pending.push(child);
  }
 }
 for (const id of spaces) {
  let group = parent.get(id);
  const visited = new Set([id]);
  while (group !== undefined && !storeys.has(group) && !visited.has(group)) {
   visited.add(group);
   group = parent.get(group);
  }
  if (!storeys.has(group)) continue;
  const line = api.GetLine(model,id,false);
  const name = String(line.Name?.value || line.LongName?.value || '').trim();
  const box = name && spaceBounds(api,model,id);
  if (box) {
   const {boundaries,contents} = memberships.get(id);
   const types = [...boundaries].map(element=>api.GetLineType(model,element));
   const explicit = types.filter(type=>type===IFCWALL||type===IFCWALLSTANDARDCASE).length>=3
    && types.includes(IFCSLAB);
   storeys.get(group).spaces.push({name,box,members:new Set([...boundaries,...contents]),explicit});
  }
 }
 return [...storeys.values()].sort((a,b) =>
  (a.elevation ?? a.spaces[0]?.box.min.y ?? 0) - (b.elevation ?? b.spaces[0]?.box.min.y ?? 0));
}

function section(mesh, height, draw) {
 const pos = mesh.geometry.attributes.position;
 const indices = mesh.geometry.index;
 const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
 for (let i=0; i<indices.count; i+=3) {
  for (let j=0; j<3; j++) points[j].fromBufferAttribute(pos,indices.getX(i+j)).applyMatrix4(mesh.matrixWorld);
  const hits = [];
  for (let j=0; j<3; j++) {
   const a = points[j], b = points[(j+1)%3];
   if ((a.y < height) === (b.y < height)) continue;
   const fraction = (height-a.y)/(b.y-a.y);
   hits.push([a.x+(b.x-a.x)*fraction,a.z+(b.z-a.z)*fraction]);
  }
  if (hits.length === 2) draw(hits);
 }
}

export function drawFloorPlan(storey, model, lineType, title) {
 if (!storey.spaces.length) throw Error('В IFC нет помещений с геометрией на этом этаже.');
 const bounds = new THREE.Box3();
 for (const room of storey.spaces) bounds.union(room.box);
 const height = bounds.min.y + Math.min(1.10,(bounds.max.y-bounds.min.y)*.5);
 const meshes = [];
 const windows = new Map();
 model.updateMatrixWorld(true);
 for (const mesh of model.children) {
  const id = mesh.userData.expressID;
  const type = lineType(id);
  if (!floorTypes.has(type)) continue;
  const box = new THREE.Box3().setFromObject(mesh);
  if (height <= box.min.y || height >= box.max.y) continue;
  if (type === IFCWINDOW) {
   if (!windows.has(id)) windows.set(id,new THREE.Box3());
   windows.get(id).union(box);
  } else meshes.push(mesh);
  bounds.union(box);
 }
 const canvas = document.createElement('canvas');
 canvas.width = 1600; canvas.height = 1030;
 canvas.setAttribute('aria-label',title + ' · ' + storey.spaces.map(room=>room.name).join(', '));
 const ctx = canvas.getContext('2d');
 const sx = bounds.max.x-bounds.min.x, sz = bounds.max.z-bounds.min.z;
 const scale = Math.min(1390 / sx, 730 / sz);
 const map = (x,z) => [800+(x-bounds.min.x-sx/2)*scale,535+(z-bounds.min.z-sz/2)*scale];
 ctx.fillStyle = '#fff'; ctx.fillRect(0,0,1600,1030);
 ctx.fillStyle = '#263337'; ctx.font = '600 42px system-ui'; ctx.fillText(title,84,75);
 ctx.fillStyle = '#627078'; ctx.font = '24px system-ui'; ctx.fillText(storey.name,84,114);
 for (const room of storey.spaces) {
  const [x,y] = map(room.box.min.x,room.box.min.z);
  ctx.fillStyle = '#eef2f0';
  ctx.fillRect(x,y,(room.box.max.x-room.box.min.x)*scale,(room.box.max.z-room.box.min.z)*scale);
 }
 for (const mesh of meshes) {
  ctx.strokeStyle = '#35434a'; ctx.lineWidth = 3.4;
  ctx.beginPath();
  section(mesh,height,([a,b])=>{ctx.moveTo(...map(...a));ctx.lineTo(...map(...b));});
  ctx.stroke();
 }
 ctx.strokeStyle = '#527f99'; ctx.lineWidth = 2.2;
 for (const {min,max} of windows.values()) {
  ctx.beginPath();
  if (max.x-min.x >= max.z-min.z) {
   for (const z of [min.z,max.z]) {ctx.moveTo(...map(min.x,z));ctx.lineTo(...map(max.x,z));}
  } else {
   for (const x of [min.x,max.x]) {ctx.moveTo(...map(x,min.z));ctx.lineTo(...map(x,max.z));}
  }
  ctx.stroke();
 }
 ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '600 33px system-ui';
 for (const room of storey.spaces) {
  const center = room.box.getCenter(new THREE.Vector3());
  ctx.fillStyle = '#172d30';
  ctx.fillText(room.name,...map(center.x,center.z));
 }
 ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = '23px system-ui';
 const bar = scale*2;
 ctx.strokeStyle='#34454b';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(84,963);ctx.lineTo(84+bar,963);
 for(const x of [84,84+bar]){ctx.moveTo(x,954);ctx.lineTo(x,972);}
 ctx.stroke();
 ctx.fillText('2 м',84+bar+15,970);
 return canvas;
}
