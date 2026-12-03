import {windowMoveControl} from './window-move-control.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {PLYLoader} from 'three/examples/jsm/loaders/PLYLoader.js';
import {IfcAPI, IFCRELFILLSELEMENT, IFCWINDOW, IFCWINDOWSTANDARDCASE, IFCWALL, IFCWALLSTANDARDCASE, IFCSLAB} from 'web-ifc';
import {appendIfcMesh, disposeIfcMeshes} from './ifc-meshes.js';
import * as pdfjs from 'pdfjs-dist';
import {createSectionBox,createSectionToolbar} from './section-box.js';
import {createSectionCaps} from './section-caps.js';
import {readIfcSpaces,drawFloorPlan,initialRoomSection} from './ifc-spaces.js';
pdfjs.GlobalWorkerOptions.workerSrc='/ui/vendor/pdf.worker.min.mjs';
export class Viewer {
 constructor(host,onSelect,onStatus){this.host=host;this.onSelect=onSelect;this.status=onStatus;this.generation=0;this.page=1;this.scale=1;this.resize=new ResizeObserver(()=>this.resize3d());this.resize.observe(host);}
 async focusSelection(selection){
  if(!selection||selection.file_id!==this.file?.file_id)return;
  if(selection.kind==='ifc'){this.restoreIfc?.(selection.elements?.length?selection.elements:[selection]);return;}
  if(this.pdf&&selection.page!==this.page){this.page=selection.page;await this.drawPage();}
  if(!this.wrap||!selection.bbox)return;this.wrap.querySelector('.context-selection')?.remove();const [x,y,w,h]=selection.bbox;
  const box=document.createElement('div');box.className='drawing-selection context-selection';Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});this.wrap.append(box);box.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 setActivity(selection,active){
  const key=active&&selection?.file_id===this.file?.file_id?JSON.stringify([selection.file_id,selection.elements?.map(e=>e.express_id)||selection.express_id,selection.bbox]):null;
  if(key===this.activityKey)return;this.activityKey=key;
  for(const [mesh,color] of this.activityMeshes||[])mesh.material.emissive.copy(color);this.activityMeshes=[];
  this.host.classList.toggle('document-active',!!key);
  if(!key)return;
  if(selection.kind==='ifc'&&this.model){const ids=new Set(selection.elements?.length?selection.elements.map(e=>e.express_id):[selection.express_id]);this.activityMeshes=this.model.children.filter(m=>ids.has(m.userData.expressID)).map(m=>[m,m.material.emissive.clone()]);}
 }
 clearSelection(){this.deselect?.();this.onSelect(null);}
 clear(){this.setActivity(null,false);this.restoreIfc=null;this.focusGlobalId=null;this.bindFindings=null;this.presentIfc=null;this.ifcFloorDrawings=null;this.fitBox=null;this.clipPlanes=null;this.markerKey=null;this.deselect=null;this.generation++;this.renderTask?.cancel();this.renderTask=null;this.pdfLoadingTask?.destroy().catch(()=>{});this.pdfLoadingTask=null;this.pdf=null;this.cleanup?.();this.cleanup=null;this.scene=null;this.renderer=null;this.file=null;this.source=null;this.wrap=null;this.host.replaceChildren();this.onSelect(null);}
 async open(file,blob){this.clear();const generation=this.generation;this.file=file;this.scale=1;this.page=1;this.status('Loading '+file.name+'…');try{
 const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='ifc'){await this.ifc(new Uint8Array(await blob.arrayBuffer()),generation);}
 else if(ext==='pdf'){const bytes=new Uint8Array(await blob.arrayBuffer());if(generation!==this.generation)return;const task=pdfjs.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true});this.pdfLoadingTask=task;const pdf=await task.promise;if(generation!==this.generation)return;this.pdf=pdf;await this.drawPage();}
 else if(['png','jpg','jpeg','webp'].includes(ext)){const bitmap=await createImageBitmap(blob);if(generation!==this.generation){bitmap.close();return;}const canvas=document.createElement('canvas');const ratio=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*ratio);canvas.height=Math.round(bitmap.height*ratio);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();this.showDrawing(canvas);}
 else {const pre=document.createElement('pre');pre.className='document-text';pre.textContent=(await blob.text()).slice(0,100000);if(generation!==this.generation)return;this.host.append(pre);this.status('Text preview. Region selection is available for PDF and images.');return;}
 }catch(error){if(generation===this.generation)this.status('Cannot display this document: '+error.message);}}
 async drawPage(){const generation=this.generation;const page=await this.pdf.getPage(this.page);if(generation!==this.generation)return;const base=page.getViewport({scale:1});const viewport=page.getViewport({scale:Math.min(2,2400/Math.max(base.width,base.height))});const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);this.renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport});await this.renderTask.promise;this.renderTask=null;if(generation!==this.generation)return;this.showDrawing(canvas);this.status(`Page ${this.page} / ${this.pdf.numPages} · drag to select an area`);}
 async next(delta){if(!this.pdf||this.renderTask)return;this.page=Math.max(1,Math.min(this.pdf.numPages,this.page+delta));this.onSelect(null);await this.drawPage();}
 showDrawing(canvas){this.host.replaceChildren();this.source=canvas;this.scene=null;this.onSelect(null);const wrap=document.createElement('div');wrap.className='drawing-sheet';wrap.append(canvas);this.host.append(wrap);this.wrap=wrap;this.scale=1;this.zoom(1);this.status('Drag on the drawing to select an area for Inspector.');let start=null,box;this.deselect=()=>box?.remove();
 canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom(Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.002));},{passive:false});
 const point=e=>{const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))];};
 canvas.onpointerdown=e=>{if(e.button!==0)return;start=point(e);canvas.setPointerCapture(e.pointerId);box?.remove();box=document.createElement('div');box.className='drawing-selection';wrap.append(box);};
 canvas.onpointermove=e=>{if(!start)return;const p=point(e),r=canvas.getBoundingClientRect();Object.assign(box.style,{left:Math.min(p[0],start[0])*100+'%',top:Math.min(p[1],start[1])*100+'%',width:Math.abs(p[0]-start[0])*100+'%',height:Math.abs(p[1]-start[1])*100+'%'});};
 canvas.onpointerup=e=>{if(!start)return;const p=point(e),x=Math.min(start[0],p[0]),y=Math.min(start[1],p[1]),w=Math.abs(start[0]-p[0]),h=Math.abs(start[1]-p[1]);start=null;if(w<.005||h<.005){box?.remove();return;}const crop=document.createElement('canvas');const ratio=Math.min(1,1000/Math.max(w*canvas.width,h*canvas.height));crop.width=Math.max(1,Math.round(w*canvas.width*ratio));crop.height=Math.max(1,Math.round(h*canvas.height*ratio));const ctx=crop.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,crop.width,crop.height);ctx.drawImage(canvas,x*canvas.width,y*canvas.height,w*canvas.width,h*canvas.height,0,0,crop.width,crop.height);this.onSelect({file_id:this.file.file_id,kind:'region',page:this.page,bbox:[x,y,w,h],label:`${this.file.name} · page ${this.page} · selected area`,image_data:this.image(crop)});};canvas.onpointercancel=()=>{start=null;box?.remove();};
 }
 image(canvas){let result=canvas.toDataURL('image/jpeg',.75);if(result.length>350000){const small=document.createElement('canvas');small.width=Math.max(1,Math.round(canvas.width*.5));small.height=Math.max(1,Math.round(canvas.height*.5));small.getContext('2d').drawImage(canvas,0,0,small.width,small.height);result=small.toDataURL('image/jpeg',.6);}return result.length<=350000?result:null;}
 zoom(factor){if(this.scene){if(factor===1){this.fit();return;}this.camera.position.sub(this.controls.target).multiplyScalar(1/factor).add(this.controls.target);this.controls.update();return;}if(!this.source)return;this.scale=factor===1?1:Math.max(.25,Math.min(5,this.scale*factor));const width=Math.max(100,Math.min(this.host.clientWidth-40,(this.host.clientHeight-40)*this.source.width/this.source.height))*this.scale;this.source.style.width=width+'px';this.source.style.height='auto';this.wrap.style.width=width+'px';}
 resize3d(){if(!this.renderer)return;const w=Math.max(1,this.host.clientWidth),h=Math.max(1,this.host.clientHeight);const size=this.renderer.getSize(new THREE.Vector2());if(size.x===w&&size.y===h)return;this.renderer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.renderer.render(this.scene,this.camera);}
 fit({preserveDirection=false}={}){
  if(!this.scene)return;
  const box=this.fitBox || new THREE.Box3().setFromObject(this.model);
  const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()).length();
  const distance=Math.max(1,size)*(this.fitBox?1.38/Math.min(1,this.camera.aspect):1.5);
  const direction=preserveDirection
   ? this.camera.getWorldDirection(new THREE.Vector3()).negate()
   : new THREE.Vector3(1,this.sectionBox?2.9:this.fitBox?1.2:.8,1).normalize();
  this.controls.target.copy(center);
  this.camera.position.copy(center).addScaledVector(direction,distance);
  this.camera.near=Math.max(.001,size/10000);
  this.camera.far=Math.max(100,size*20);
  this.camera.updateProjectionMatrix();
  this.controls.update();
 }
 async ifc(data,generation){const api=new IfcAPI();api.SetWasmPath('/ui/vendor/',true);await api.Init();if(generation!==this.generation)return;const id=api.OpenModel(data,{COORDINATE_TO_ORIGIN:true});if(id<0)throw Error('Unsupported IFC');const scene=new THREE.Scene();scene.background=new THREE.Color('#eef0e9');const model=new THREE.Group();scene.add(model);scene.add(new THREE.HemisphereLight(0xffffff,0x65715a,2));const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(5,10,8);scene.add(light);const budget={vertices:0};
 try{api.StreamAllMeshes(id,mesh=>appendIfcMesh(api,id,mesh,model,budget));}catch(error){api.CloseModel(id);disposeIfcMeshes(model);throw error;}
 if(!model.children.length){api.CloseModel(id);throw Error('No displayable geometry in IFC');}
 const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));const camera=new THREE.PerspectiveCamera(45,1,.01,10000);this.host.replaceChildren(renderer.domElement);const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;this.scene=scene;this.model=model;this.renderer=renderer;this.camera=camera;this.controls=controls;this.resize3d();this.fit();let markers=[],markerLayer;
 let caps=null, capSources=[], sectionDirty=false, previousPreview=null, viewRequest=null;
 const editor=this.saveIfcRevision ? windowMoveControl(this,api,id,data,()=>viewRequest) : null;
 const lineTypes=new Map();
 const typeOf=eid=>{
  if(!lineTypes.has(eid))lineTypes.set(eid,api.GetLineType(id,eid));
  return lineTypes.get(eid);
 };
 function clearSection(viewer){
  viewer.sectionBox?.dispose();viewer.sectionBox=null;sectionToolbar.pressed(false);
  caps?.dispose();caps=null;capSources=[];
 }

 this.bindFindings=(rows,current)=>{
  const key=JSON.stringify([rows.map(r=>[r.id,r.guid,r.status,r.label]),current]);if(this.markerKey===key)return;this.markerKey=key;
  markerLayer?.remove();markerLayer=document.createElement('div');markerLayer.className='gv-model-markers';this.host.append(markerLayer);markers=[];
  const groups=new Map();for(const row of rows){if(!row.guid)continue;if(!groups.has(row.guid))groups.set(row.guid,[]);groups.get(row.guid).push(row);}
  for(const [guid,group] of groups){const eid=Number(api.GetExpressIdFromGuid(id,guid));if(!Number.isInteger(eid))continue;const meshes=model.children.filter(m=>m.userData.expressID===eid);if(!meshes.length)continue;const box=new THREE.Box3();for(const mesh of meshes)box.union(new THREE.Box3().setFromObject(mesh));const point=box.getCenter(new THREE.Vector3()),button=document.createElement('button');button.type='button';button.className='gv-model-marker';button.dataset.status=group.length===1?group[0].status:'unreviewed';button.textContent=group.length>1?'…':({confirmed:'!',needs_more_data:'?',rejected:'−'}[group[0].status]||'?');button.setAttribute('aria-label',group.length===1?group[0].label:group.length+' entries for this IFC element');button.setAttribute('aria-pressed',String(group.some(r=>r.id===current)));button.onclick=()=>this.onPick?.(guid);markerLayer.append(button);markers.push({point,button});}
 };
 // Fit the depth interval to the building, including thin IFC finish layers.
 const bounds = new THREE.Box3().setFromObject(model);
 const boundsCenter = bounds.getCenter(new THREE.Vector3());
 const halfSize = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
 const forward = new THREE.Vector3(), toCenter = new THREE.Vector3();
 const padding = Math.max(.1, halfSize.length() * .1);
 function updateDepthRange(){
  camera.getWorldDirection(forward);
  const centreDepth = toCenter.subVectors(boundsCenter,camera.position).dot(forward);
  const extent = Math.abs(forward.x)*halfSize.x + Math.abs(forward.y)*halfSize.y + Math.abs(forward.z)*halfSize.z + padding;
  const near = Math.max(.005,centreDepth-extent), far = Math.max(near+1,centreDepth+extent);
  if(camera.near!==near || camera.far!==far){
   camera.near=near;camera.far=far;camera.updateProjectionMatrix();
  }
 }
 let raf;const draw=()=>{controls.update();updateDepthRange();
 if(this.sectionBox){
  this.sectionBox.update();
  const preview=editor?.preview;
  if(sectionDirty || previousPreview!==preview){
   const replaced=preview?.children.filter(mesh=>[IFCWALL,IFCWALLSTANDARDCASE,IFCSLAB].includes(typeOf(mesh.userData.expressID))) || [];
   caps.update(this.fitBox,this.clipPlanes,[...capSources,...replaced]);
   previousPreview=preview;
   sectionDirty=false;
  }
 }
 editor?.positionGrip();const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;for(const [mesh] of this.activityMeshes||[])mesh.material.emissive.setRGB(.08,.13+(reduced?0:.06*Math.sin(performance.now()/450)),.025);renderer.render(scene,camera);for(const marker of markers){const p=marker.point.clone().project(camera);marker.button.hidden=p.z< -1||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1;marker.button.style.left=(p.x+1)*50+'%';marker.button.style.top=(1-p.y)*50+'%';}raf=requestAnimationFrame(draw);};draw();const ray=new THREE.Raycaster();let down,highlight=[],selected=new Map();this.deselect=()=>{highlight.forEach(m=>m.material.emissive.set(0));highlight=[];selected.clear();editor?.select(null);};
 renderer.domElement.onpointerdown=e=>{down=[e.clientX,e.clientY];};renderer.domElement.onpointerup=e=>{
 if(editor?.active||!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
 const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);
 const pickable=model.children.filter(mesh=>mesh.visible);pickable.push(...openingHighlights.children);if(caps)pickable.push(...caps.group.children);
 const hit=ray.intersectObjects(pickable).find(point=>!this.clipPlanes||this.clipPlanes.every(plane=>plane.distanceToPoint(point.point)>=0));if(!hit)return;const express_id=hit.object.userData.expressID;
 const additive=e.shiftKey||e.metaKey||e.ctrlKey||this.multiSelect;
 if(!additive)selected.clear();
 if(additive&&selected.has(express_id))selected.delete(express_id);
 else{if(selected.size>=20){this.status('Select up to 20 elements. Click a selected element to remove it.');return;}
 const line=api.GetLine(id,express_id,false),type=api.GetNameFromTypeCode(line.type),properties={};this.onPick?.(line.GlobalId?.value||null);for(const key of ['Name','Description','ObjectType','Tag','PredefinedType']){const value=line[key]?.value;if(value!=null)properties[key]=String(value).slice(0,500);}
 selected.set(express_id,{express_id,global_id:line.GlobalId?.value||null,label:`${type} · ${properties.Name||'#'+express_id}`,properties});}
 highlight.forEach(m=>m.material.emissive.set(0));highlight=model.children.filter(m=>selected.has(m.userData.expressID));highlight.forEach(m=>m.material.emissive.set('#547e36'));renderer.render(scene,camera);
 const elements=[...selected.values()];editor?.select(elements.length===1 && [IFCWINDOW,IFCWINDOWSTANDARDCASE].includes(typeOf(elements[0].express_id)) ? elements[0].express_id : null);this.onSelect(elements.length?{file_id:this.file.file_id,kind:'ifc',...elements[0],label:elements.length===1?elements[0].label:`${elements.length} BIM elements selected`,elements,image_data:this.image(renderer.domElement)}:null);
 };

 this.restoreIfc=elements=>{this.deselect();const ids=new Set(elements.map(e=>e.express_id));highlight=model.children.filter(m=>ids.has(m.userData.expressID));highlight.forEach(m=>m.material.emissive.set('#547e36'));renderer.render(scene,camera);};
 this.focusGlobalId=guid=>{
  if(!guid)return false;
  const eid=Number(api.GetExpressIdFromGuid(id,guid));if(!Number.isInteger(eid))return false;
  const matches=model.children.filter(m=>m.userData.expressID===eid);if(!matches.length)return false;
  this.deselect();highlight=matches;highlight.forEach(m=>m.material.emissive.set('#85641e'));
  const box=new THREE.Box3();for(const mesh of matches)box.union(new THREE.Box3().setFromObject(mesh));
  const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()).length();controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(1,.6,1).normalize().multiplyScalar(Math.max(.5,size)*1.6));controls.update();this.status('Showing the IFC reference element. Scan-to-IFC alignment is not supplied.');return true;
 };
 this.cleanup=()=>{cancelAnimationFrame(raf);editor?.dispose();clearWindowColors();clearSection(this);sectionToolbar.dispose();controls.dispose();disposeIfcMeshes(model);renderer.dispose();api.CloseModel(id);};this.status('Rotate: drag · pan: right-drag · zoom: scroll · select: click · add/remove: Shift + click');
 let storeys;
 const spatialIndex=()=>storeys||=readIfcSpaces(api,id);
 this.ifcFloorDrawings=level=>spatialIndex()[level-1]?.drawings || [];
 // Highlight materials are local to this viewer and restored on every view change.
 const windowStyles=new Map();
 let openingsByWindow;
 const openingHighlights=new THREE.Group();
 openingHighlights.name='Window opening highlights';
 scene.add(openingHighlights);
 const fillWindowOpenings=(matches,color)=>{
  if(!matches.size)return;
  if(!openingsByWindow){
   openingsByWindow=new Map();
   const relations=api.GetLineIDsWithType(id,IFCRELFILLSELEMENT);
   for(let i=0;i<relations.size();i++){
    const relation=api.GetLine(id,relations.get(i),false);
    openingsByWindow.set(relation.RelatedBuildingElement.value,relation.RelatingOpeningElement.value);
   }
  }
  for(const windowId of matches){
   const openingId=openingsByWindow.get(windowId);
   if(openingId===undefined)continue;
   const flat=api.GetFlatMesh(id,openingId);
   try{
    const first=openingHighlights.children.length;
    appendIfcMesh(api,id,flat,openingHighlights,{vertices:0});
    for(const mesh of openingHighlights.children.slice(first))mesh.userData.expressID=windowId;
   }finally{flat.delete?.();}
  }
  for(const mesh of openingHighlights.children){
   mesh.material.color.set(color);
   mesh.material.transparent=false;
   mesh.material.opacity=1;
   mesh.material.clippingPlanes=this.clipPlanes;
  }
 };
 const clearWindowColors=()=>{
  disposeIfcMeshes(openingHighlights);
  openingHighlights.clear();
  for(const [mesh,original] of windowStyles){
   mesh.material.color.copy(original.color);
   mesh.material.opacity=original.opacity;
   mesh.material.transparent=original.transparent;
  }
  windowStyles.clear();
  sectionToolbar.showClearHighlights(false);
 };
 const showWholeBuilding=()=>{
  editor?.reset();viewRequest=null;
  clearWindowColors();

  clearSection(this);
  sectionDirty=false;
  this.fitBox=null;this.clipPlanes=null;
  renderer.localClippingEnabled=false;
  for(const mesh of model.children){
   mesh.visible=true;
   mesh.material.clippingPlanes=null;
  }
  this.deselect();this.onSelect(null);
  this.fit();this.status('Whole building · 3D');
 };
 const startSection=initial=>{
  for(const mesh of model.children){
   if(mesh.visible && [IFCWALL,IFCWALLSTANDARDCASE,IFCSLAB].includes(typeOf(mesh.userData.expressID))){
    capSources.push(mesh);
   }
  }
  caps=createSectionCaps(scene);
  this.sectionBox=createSectionBox(this,initial,()=>{
   sectionDirty=true;
  });
  sectionToolbar.pressed(true);
  sectionDirty=true;

 };
 const sectionToolbar=createSectionToolbar(this.host,()=>{
  if(this.sectionBox)sectionToolbar.pressed(this.sectionBox.toggleHandles());
  else startSection(this.fitBox?.clone() || new THREE.Box3().setFromObject(model).expandByScalar(.015));
 },showWholeBuilding,()=>{
  clearWindowColors();
  this.clearSelection();
  this.status('');
 });
 this.presentIfc=request=>{
  editor?.reset();
  if(request.mode!=='highlight_windows')viewRequest={...request};
  clearWindowColors();
  const storeys=spatialIndex();
  if(request.mode==='highlight_windows'){
   const floor=storeys.find(level=>Number.isFinite(level.elevation)&&level.elevation>=0) || storeys[0];
   if(!floor)throw Error('No IFC storey is available.');
   this.clearSelection();
   const room=floor.spaces.find(space=>space.name.toUpperCase()==='B01');
   const meshes=model.children.filter(mesh=>floor.members.has(mesh.userData.expressID) && [IFCWINDOW,IFCWINDOWSTANDARDCASE].includes(typeOf(mesh.userData.expressID)));
   const ids=[...new Set(meshes.map(mesh=>mesh.userData.expressID))].sort((a,b)=>a-b);
   const matches=new Set();
   let otherIndex=0;
   for(const eid of ids){
    const inB01=room?.members.has(eid);
    const age=inB01?1:2+otherIndex%5;
    const inspected=!inB01 && otherIndex%2===0;
    if(!inB01)otherIndex++;
    if(age<(request.installed_min_days_ago??0) || age>(request.installed_max_days_ago??Infinity))continue;
    if(request.inspection_status && (request.inspection_status==='inspected')!==inspected)continue;
    matches.add(eid);
   }
   const inspectedView=request.inspection_status==='inspected';
   const color=inspectedView?'#009cdf':'#ff8a08';
   const visibleMatches=new Set(meshes.filter(mesh=>mesh.visible && matches.has(mesh.userData.expressID)).map(mesh=>mesh.userData.expressID));
   fillWindowOpenings(visibleMatches,color);
   for(const mesh of meshes){
    if(!matches.has(mesh.userData.expressID))continue;
    const mat=mesh.material;
    windowStyles.set(mesh,{color:mat.color.clone(),opacity:mat.opacity,transparent:mat.transparent});
    mat.color.set(color);mat.opacity=1;mat.transparent=false;
   }
   if(matches.size===1){
    const [express_id]=matches;
    const line=api.GetLine(id,express_id,false);
    this.onSelect({file_id:this.file.file_id,kind:'ifc',express_id,global_id:line.GlobalId?.value,
     label:line.Name?.value || 'Window #'+express_id});
   }
   sectionToolbar.showClearHighlights(matches.size>0);
   const status=request.inspection_status || 'installed';
   this.status(`Demo · ${floor.name} · ${matches.size} ${status} window(s) · ${inspectedView?'blue':'orange'}`);
   return;
  }
  if(request.mode==='floor_plan'){
   const storey=storeys[request.storey-1];
   if(!storey)throw Error('Запрошенный этаж не найден в IFC.');
   const title=`План этажа ${request.storey}`;
   const canvas=drawFloorPlan(storey,model,eid=>api.GetLineType(id,eid),title);
   this.cleanup();this.cleanup=null;this.renderer=null;this.model=null;
   this.restoreIfc=null;this.focusGlobalId=null;this.bindFindings=null;this.presentIfc=null;this.ifcFloorDrawings=null;
   this.showDrawing(canvas);this.status(title);
   return;
  }
  if(request.mode==='storey_3d'){
   const storey=storeys[request.storey-1];
   if(!storey)throw Error('Floor '+request.storey+' was not found in this IFC.');
   const bounds=new THREE.Box3();
   for(const mesh of model.children){
    if(storey.members.has(mesh.userData.expressID))bounds.expandByObject(mesh);
   }
   if(bounds.isEmpty())throw Error('No model geometry is assigned to '+storey.name+'.');
   clearSection(this);sectionDirty=false;
   this.clipPlanes=null;renderer.localClippingEnabled=false;
   for(const mesh of model.children){
    mesh.visible=storey.members.has(mesh.userData.expressID);
    mesh.material.clippingPlanes=null;
   }
   startSection(bounds.expandByScalar(.015));
   this.deselect();this.onSelect(null);this.fit({preserveDirection:true});
   this.status(storey.name+' · 3D');return;
  }
  const matches=storeys.flatMap(storey=>storey.spaces)
   .filter(room=>room.name.toUpperCase()===request.room_id.toUpperCase());
  if(matches.length!==1)throw Error(matches.length?'В IFC есть несколько помещений с таким номером.':'Помещение с таким номером не найдено в IFC.');

  clearSection(this);
  const {box,name,members,explicit}=matches[0];
  if(name.toUpperCase()==='B01'){
   const initial=initialRoomSection(matches[0], model, typeOf);
   // A shared B01 wall and floor can extend into A01. Intersect the model
   // with the box so extending a face reveals the real adjoining geometry.
   for(const mesh of model.children)mesh.visible=true;
   startSection(initial);
   this.deselect();this.onSelect(null);this.fit({preserveDirection:true});this.status(`Помещение ${name} · 3D`);
   return;
  }
  const {min,max}=box;
  this.fitBox=box;
  this.clipPlanes=[
   new THREE.Plane(new THREE.Vector3(1,0,0),-min.x+.19),
   new THREE.Plane(new THREE.Vector3(-1,0,0),max.x-.01),
   new THREE.Plane(new THREE.Vector3(0,1,0),-min.y+.16),
   new THREE.Plane(new THREE.Vector3(0,-1,0),max.y-.025),
   new THREE.Plane(new THREE.Vector3(0,0,1),-min.z+.19),
   new THREE.Plane(new THREE.Vector3(0,0,-1),max.z-.01),
  ];
  renderer.localClippingEnabled=true;
  for(const mesh of model.children){
   const id=mesh.userData.expressID;
   mesh.visible=explicit?members.has(id):members.has(id)||box.intersectsBox(new THREE.Box3().setFromObject(mesh));
   mesh.material.clippingPlanes=this.clipPlanes;
   mesh.material.needsUpdate=true;
  }

  this.deselect();this.onSelect(null);this.fit({preserveDirection:true});this.status(`Помещение ${name} · 3D`);
 };
 }
}

// Reuses document rendering/lifecycle. Geometry preview never changes model
// coordinates or infers segment positions from a compact-result object name.
export class GeometryModel extends Viewer {
 constructor(host,onPick,onStatus){super(host,()=>{},onStatus);this.onPick=onPick;}
 setFindings(rows,current){this.bindFindings?.(rows,current);}
 async openArtifact(kind,blob){
  if(kind==='ifc'){await this.open({file_id:'geometry-reference',name:'reference.ifc'},blob);return;}
  this.clear();const generation=this.generation;
  const bytes=await blob.arrayBuffer();if(generation!==this.generation)return;
  const header=new TextDecoder().decode(bytes.slice(0,32000)),count=header.match(/element vertex (\d+)/),faces=header.match(/element face (\d+)/);
  if(!header.startsWith('ply')||!header.includes('end_header')||!count||Number(count[1])<1||Number(count[1])>1500000||(faces&&Number(faces[1])>3000000))throw Error('Model exceeds the supported PLY preview limits');
  const geometry=new PLYLoader().parse(bytes),position=geometry.getAttribute('position');
  if(!position||!position.count||position.count>1500000||!position.array.every(Number.isFinite)){geometry.dispose();throw Error('Model contains invalid positions');}
  const scene=new THREE.Scene();scene.background=new THREE.Color('#eef0e9');const model=new THREE.Group();scene.add(model);
  const hasFaces=kind!=='point_cloud'&&!!geometry.index;
  let object;
  if(hasFaces){geometry.computeVertexNormals();object=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:geometry.hasAttribute('color')?0xffffff:0x71a9a2,vertexColors:geometry.hasAttribute('color'),side:THREE.DoubleSide,roughness:.9}));scene.add(new THREE.HemisphereLight(0xffffff,0x65715a,2));}
  else object=new THREE.Points(geometry,new THREE.PointsMaterial({size:.025,vertexColors:geometry.hasAttribute('color'),color:geometry.hasAttribute('color')?0xffffff:0x358b85,sizeAttenuation:true}));
  model.add(object);
  const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  const camera=new THREE.PerspectiveCamera(45,1,.001,10000);camera.up.set(0,0,1);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
  this.host.replaceChildren(renderer.domElement);Object.assign(this,{scene,model,renderer,camera,controls});this.resize3d();this.fit();
  let raf;const draw=()=>{controls.update();renderer.render(scene,camera);raf=requestAnimationFrame(draw);};draw();
  this.cleanup=()=>{cancelAnimationFrame(raf);controls.dispose();geometry.dispose();object.material.dispose();renderer.dispose();};
  this.status('Scan coordinates as supplied. Scan-to-IFC alignment and per-segment mesh bindings are not supplied.');
 }
}
