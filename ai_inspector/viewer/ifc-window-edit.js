import {Box3, Matrix4, Vector3} from 'three';
import {
  IFCWINDOW, IFCWINDOWSTANDARDCASE, IFCWALL, IFCWALLSTANDARDCASE, IFCLOCALPLACEMENT,
  IFCAXIS2PLACEMENT3D, IFCEXTRUDEDAREASOLID, IFCRECTANGLEPROFILEDEF,
  IFCPROJECT, IFCSPACE, IFCBUILDINGSTOREY, IFCSIUNIT, IFCCONVERSIONBASEDUNIT, IFCPLATE,
  IFCRELFILLSELEMENT, IFCRELVOIDSELEMENT, IFCRELREFERENCEDINSPATIALSTRUCTURE,
  IFCRELCONTAINEDINSPATIALSTRUCTURE, IFCRELSPACEBOUNDARY, IFCRELAGGREGATES,
  IFCRELNESTS, IFCRELASSOCIATESDOCUMENT, IFCDOCUMENTREFERENCE,
} from 'web-ifc';

function lines(api, model, type, inherited = false) {
  const ids = api.GetLineIDsWithType(model, type, inherited);
  try { return Array.from(ids, id => api.GetLine(model, id)); }
  finally { ids.delete?.(); }
}

function one(items, message) {
  if (items.length !== 1) throw Error(message);
  return items[0];
}

function transform(api, model, id) {
  return id ? new Matrix4().fromArray(api.GetWorldTransformMatrix(model, id)) : new Matrix4();
}

function lengthScale(api, model) {
  const project = one(lines(api, model, IFCPROJECT), 'Expected one IFC project.');
  const units = api.GetLine(model, project.UnitsInContext.value, true).Units;
  const unit = one(units.filter(unit => unit.UnitType?.value === 'LENGTHUNIT'), 'Unknown IFC length unit.');
  const prefixes = {EXA:18, PETA:15, TERA:12, GIGA:9, MEGA:6, KILO:3, HECTO:2, DECA:1,
    DECI:-1, CENTI:-2, MILLI:-3, MICRO:-6, NANO:-9, PICO:-12, FEMTO:-15, ATTO:-18};
  function scale(unit) {
    if (unit.type === IFCSIUNIT && unit.Name?.value === 'METRE') {
      return 10 ** (unit.Prefix ? prefixes[unit.Prefix.value] : 0);
    }
    if (unit.type === IFCCONVERSIONBASEDUNIT) {
      const factor = unit.ConversionFactor;
      return Number(factor.ValueComponent.value) * scale(factor.UnitComponent);
    }
    return NaN;
  }
  const result = scale(unit);
  if (!Number.isFinite(result) || result <= 0) throw Error('Unsupported IFC length unit.');
  return result;
}

// Only edit hosts whose Body is an uncut straight prism. A tessellated wall
// may already contain a permanent hole, even when the IFC also declares a void.
function wallAxis(api, model, wall) {
  const get = ref => api.GetLine(model, ref.value);
  const shape = get(wall.Representation);
  const error = 'Moving windows requires a straight rectangular wall with an IFC opening.';
  const body = one(shape.Representations.map(get).filter(rep => rep.RepresentationIdentifier?.value === 'Body'), error);
  const solid = get(one(body.Items, error));
  if (solid.type !== IFCEXTRUDEDAREASOLID) throw Error(error);
  const profile = get(solid.SweptArea);
  if (profile.type !== IFCRECTANGLEPROFILEDEF) throw Error(error);
  const placement = transform(api, model, wall.ObjectPlacement.value)
    .multiply(transform(api, model, solid.Position?.value));
  const extrusion = new Vector3().fromArray(get(solid.ExtrudedDirection).DirectionRatios.map(r => r.value));
  if (Math.abs(extrusion.transformDirection(placement).z) < .99999) throw Error(error);
  placement.multiply(transform(api, model, profile.Position?.value));
  const axis = profile.XDim.value >= profile.YDim.value ? new Vector3(1,0,0) : new Vector3(0,1,0);
  axis.transformDirection(placement);
  if (Math.abs(axis.z) > 1e-5) throw Error('The wall axis must be horizontal.');
  if ((Math.abs(axis.x) >= Math.abs(axis.y) ? axis.x : axis.y) < 0) axis.negate();
  return axis;
}

function extent(api, model, id, axis) {
  const flat = api.GetFlatMesh(model, id);
  const box = new Box3();
  const p = new Vector3();
  let min = Infinity, max = -Infinity;
  try {
    for (let i = 0; i < flat.geometries.size(); i++) {
      const placed = flat.geometries.get(i);
      const matrix = new Matrix4().fromArray(placed.flatTransformation);
      const geometry = api.GetGeometry(model, placed.geometryExpressID);
      try {
        const vertices = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
        for (let j = 0; j < vertices.length; j += 6) {
          p.fromArray(vertices,j).applyMatrix4(matrix);
          box.expandByPoint(p);
          const value = p.dot(axis);
          min = Math.min(min,value);
          max = Math.max(max,value);
        }
      } finally { geometry.delete(); }
    }
  } finally { flat.delete?.(); }
  if (box.isEmpty()) throw Error('Missing geometry for the window, its opening, wall or room.');
  return {min, max, box};
}

function spatialContext(api, model, windowId, openingId, wallId) {
  const roomIds = new Set(), storeyIds = new Set();
  for (const type of [IFCRELREFERENCEDINSPATIALSTRUCTURE, IFCRELCONTAINEDINSPATIALSTRUCTURE]) {
    for (const rel of lines(api, model, type)) {
      const ids = rel.RelatedElements.map(ref => ref.value);
      const target = rel.RelatingStructure.value;
      const relatedWindow = ids.includes(windowId) || ids.includes(openingId);
      if (relatedWindow && api.GetLineType(model,target) === IFCSPACE) roomIds.add(target);
      if ((relatedWindow || ids.includes(wallId)) && api.GetLineType(model,target) === IFCBUILDINGSTOREY) storeyIds.add(target);
    }
  }
  for (const rel of lines(api, model, IFCRELSPACEBOUNDARY, true)) {
    if ([windowId, openingId].includes(rel.RelatedBuildingElement?.value)) roomIds.add(rel.RelatingSpace.value);
  }
  const parents = new Map();
  for (const rel of lines(api, model, IFCRELAGGREGATES)) {
    for (const child of rel.RelatedObjects) parents.set(child.value, rel.RelatingObject.value);
  }
  for (const room of roomIds) {
    const visited = new Set();
    let current = room;
    while (current && !visited.has(current)) {
      visited.add(current);
      if (api.GetLineType(model,current) === IFCBUILDINGSTOREY) { storeyIds.add(current); break; }
      current = parents.get(current);
    }
  }
  return {roomIds,storeyIds};
}

function windowProducts(api,model,windowId,openingId) {
  const products = new Set([windowId,openingId]);
  const children = new Map();
  for (const type of [IFCRELAGGREGATES, IFCRELNESTS]) {
    for (const rel of lines(api,model,type)) {
      const parent = rel.RelatingObject.value;
      if (!children.has(parent)) children.set(parent,[]);
      children.get(parent).push(...rel.RelatedObjects.map(ref => ref.value));
    }
  }
  for (const id of products) for (const child of children.get(id) || []) products.add(child);
  return products;
}

function checkInfill(api,model,holeBox,direction,storeyIds,products) {
  // Some IFCs model the glazing/frame as a separate plate. An orphan pane
  // cannot safely follow a parent inferred solely from spatial proximity.
  const glazingZone = holeBox.clone().expandByScalar(.05);
  for (const rel of lines(api,model,IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
    if (!storeyIds.has(rel.RelatingStructure.value)) continue;
    for (const ref of rel.RelatedElements) {
      if (products.has(ref.value) || api.GetLineType(model,ref.value) !== IFCPLATE) continue;
      const plate = api.GetLine(model,ref.value);
      if (!plate.Representation) continue;
      const bounds = extent(api,model,ref.value,direction);
      if (glazingZone.containsBox(bounds.box)) {
        const name = api.GetLine(model,[...products][0]).Name?.value || '';
        const plateName = plate.Name?.value || '';
        const wing = name.match(/^(West|East) wing glazing$/i);
        if ((/^W-B[0-9]+-01$/.test(name) && plateName === 'B window glazing') ||
            (wing && plateName.toLowerCase() === (wing[1]+' wing aluminum frame').toLowerCase())) {
          products.add(ref.value);
          continue;
        }
        throw Error('This opening contains a separate IFC plate. Its glazing or frame must be linked to the window before moving it.');
      }
    }
  }
}

export function getWindowMove(api, model, windowId) {
  const window = api.GetLine(model,windowId);
  if (![IFCWINDOW,IFCWINDOWSTANDARDCASE].includes(window?.type)) throw Error('Select a window to move it.');
  const fills = lines(api,model,IFCRELFILLSELEMENT);
  const openingId = one(fills.filter(r => r.RelatedBuildingElement.value === windowId),
    'The window needs one linked IFC opening.').RelatingOpeningElement.value;
  if (fills.some(r => r.RelatingOpeningElement.value === openingId && r.RelatedBuildingElement.value !== windowId)) {
    throw Error('The opening is shared with another element.');
  }
  const voids = lines(api,model,IFCRELVOIDSELEMENT);
  const wallId = one(voids.filter(r => r.RelatedOpeningElement.value === openingId),
    'The opening needs one host wall.').RelatingBuildingElement.value;
  const wall = api.GetLine(model,wallId);
  if (![IFCWALL,IFCWALLSTANDARDCASE].includes(wall.type)) throw Error('This opening is not hosted by a wall.');
  const worldAxis = wallAxis(api,model,wall);
  // web-ifc renders IFC (X,Y,Z) as Three (X,Z,-Y). COORDINATE_TO_ORIGIN only translates.
  const direction = new Vector3(worldAxis.x,0,-worldAxis.y).normalize();
  const bounds = extent(api,model,wallId,direction);
  const hole = extent(api,model,openingId,direction);
  const frame = extent(api,model,windowId,direction);
  const leftEdge = Math.min(hole.min, frame.min), rightEdge = Math.max(hole.max, frame.max);
  let left = bounds.min, right = bounds.max;
  const {roomIds,storeyIds} = spatialContext(api,model,windowId,openingId,wallId);
  const products = windowProducts(api,model,windowId,openingId);
  checkInfill(api,model,hole.box,direction,storeyIds,products);
  for (const id of roomIds) {
    const room = extent(api,model,id,direction);
    left = Math.max(left,room.min);
    right = Math.min(right,room.max);
  }
  for (const rel of voids) {
    if (rel.RelatingBuildingElement.value !== wallId || rel.RelatedOpeningElement.value === openingId) continue;
    const other = extent(api,model,rel.RelatedOpeningElement.value,direction);
    if (other.box.max.y <= hole.box.min.y || other.box.min.y >= hole.box.max.y) continue;
    if (other.max <= leftEdge) left = Math.max(left,other.max);
    else if (other.min >= rightEdge) right = Math.min(right,other.min);
    else throw Error('The window overlaps another opening in this wall.');
  }
  const min = left - leftEdge, max = right - rightEdge;
  if (min > .001 || max < -.001 || right <= left) throw Error('The opening falls outside its host wall or room.');
  return {windowId, openingId, wallId, name:window.Name?.value || 'Window', direction, worldAxis,
    center:frame.box.getCenter(new Vector3()), min:Math.min(0,min), max:Math.max(0,max),
    metresPerUnit:lengthScale(api,model), storeyIds, products};
}

function moveProducts(api, model, move, metres, edits, insert) {
  const objects = [...move.products].map(id => api.GetLine(model,id));
  const moving = new Set(objects.map(obj => obj.ObjectPlacement?.value));
  if (moving.has(undefined)) throw Error('The window assembly contains an element without a placement.');
  const copied = new Map();
  const copying = new Set();
  function local(id) {
    const line = id && api.GetLine(model,id);
    if (line?.type !== IFCLOCALPLACEMENT) throw Error('The window and opening require IFC local placements.');
    return line;
  }
  function copyPlacement(id) {
    if (copied.has(id)) return copied.get(id);
    if (copying.has(id)) throw Error('Cyclic IFC placement.');
    copying.add(id);
    const place = local(id), parent = place.PlacementRelTo?.value;
    let ancestor = parent;
    const visited = new Set([id]);
    while (ancestor && !moving.has(ancestor)) {
      if (visited.has(ancestor)) throw Error('Cyclic IFC placement.');
      visited.add(ancestor);
      ancestor = local(ancestor).PlacementRelTo?.value;
    }
    let parentId = parent, axisId = place.RelativePlacement.value;
    if (ancestor) {
      if (visited.has(ancestor)) throw Error('Cyclic IFC placement.');
      // Rebuild any intervening placement links. Nested window and opening
      // placements inherit the shift exactly once and stay nested on export.
      parentId = copyPlacement(parent);
    } else {
      const axis = api.GetLine(model,place.RelativePlacement.value);
      if (axis.type !== IFCAXIS2PLACEMENT3D) throw Error('The window and opening require 3D placements.');
      const point = api.GetLine(model,axis.Location.value);
      if (point.Coordinates.length !== 3) throw Error('The placement requires three coordinates.');
      const delta = move.worldAxis.clone().transformDirection(transform(api,model,parent).invert())
        .multiplyScalar(metres / move.metresPerUnit);
      const coordinates = point.Coordinates.map((v,i) => {
        const value = v.value + delta.getComponent(i);
        if (!Number.isFinite(value)) throw Error('Invalid window placement.');
        const [mantissa, exponent] = String(value).toUpperCase().split('E');
        return (mantissa.includes('.') ? mantissa : mantissa + '.') + (exponent ? 'E' + exponent : '');
      });
      const newPoint = insert('IFCCARTESIANPOINT((' + coordinates.join(',') + '))');
      const reference = ref => ref ? '#' + ref.value : '$';
      axisId = insert('IFCAXIS2PLACEMENT3D(#' + newPoint + ',' + reference(axis.Axis) + ',' + reference(axis.RefDirection) + ')');
    }
    const result = insert('IFCLOCALPLACEMENT(' + (parentId ? '#' + parentId : '$') + ',#' + axisId + ')');
    copying.delete(id);
    copied.set(id,result);
    return result;
  }
  for (const obj of objects) {
    // ObjectPlacement is the sixth inherited STEP attribute of IfcProduct.
    edits.set(obj.expressID,{field:5,text:'#' + copyPlacement(obj.ObjectPlacement.value),guid:obj.GlobalId.value});
  }
}

// STEP string literals and comments can contain commas, semicolons or "#42=".
// Scan only the selected records' argument boundaries and splice ASCII into
// the original bytes. This retains every other record, encoding and header.
function updateStep(bytes, edits, added) {
  const text = new TextDecoder('windows-1252').decode(bytes);
  const tokens = /'(?:[^']|'')*'|"[^"]*"|\/\*[\s\S]*?\*\/|#(\d+)\s*=|[(),;]/g;
  const replacements = [];
  const found = new Set();
  let record = null, insertion = null;
  for (const token of text.matchAll(tokens)) {
    const symbol = token[0];
    if (token[1]) {
      const id = Number(token[1]);
      record = edits.has(id) ? {id,start:token.index,depth:0,fields:[]} : null;
      if (record && insertion === null) insertion = token.index;
      continue;
    }
    if (!record) continue;
    if (symbol === '(') {
      if (record.depth++ === 0) record.fieldStart = token.index+1;
    } else if (symbol === ',' && record.depth === 1) {
      record.fields.push([record.fieldStart,token.index]);
      record.fieldStart = token.index+1;
    } else if (symbol === ')') {
      if (--record.depth === 0) record.fields.push([record.fieldStart,token.index]);
    } else if (symbol === ';' && record.depth === 0) {
      const change = edits.get(record.id);
      const [a,b] = record.fields[0] || [];
      if (text.slice(a,b).replace(/\/\*[\s\S]*?\*\//g,'').trim() !== "'" + change.guid + "'" || found.has(record.id)) {
        throw Error('The source IFC does not match the selected element.');
      }
      const span = change.remove ? [record.start,token.index+1] : record.fields[change.field];
      if (!span) throw Error('Invalid IFC product record.');
      replacements.push({start:span[0],end:span[1],text:change.text || ''});
      found.add(record.id);
      record = null;
    }
  }
  if (found.size !== edits.size || insertion === null) throw Error('Cannot locate the IFC records in the source file.');
  replacements.unshift({start:insertion,end:insertion,text:added.join('\n')+'\n'});
  const encoder = new TextEncoder();
  const length = replacements.reduce((size,r) => size + r.text.length - (r.end-r.start),bytes.length);
  const output = new Uint8Array(length);
  let read = 0, written = 0;
  for (const r of replacements) {
    output.set(bytes.subarray(read,r.start),written);
    written += r.start-read;
    output.set(encoder.encode(r.text),written);
    written += r.text.length;
    read = r.end;
  }
  output.set(bytes.subarray(read),written);
  return output;
}

export function exportWindowMove(api, model, sourceBytes, move, offsetMetres) {
  if (!Number.isFinite(offsetMetres) || offsetMetres < move.min - 1e-6 || offsetMetres > move.max + 1e-6) {
    throw Error('The window must stay inside its wall and room.');
  }
  if (offsetMetres === 0) return sourceBytes.slice();
  const edits = new Map(), added = [];
  let nextId = api.GetMaxExpressID(model);
  function insert(entity) {
    const id = ++nextId;
    added.push('#' + id + '=' + entity + ';');
    return id;
  }
  moveProducts(api,model,move,offsetMetres,edits,insert);
  return updateStep(sourceBytes,edits,added);
}
