// Deux bandes de crampons sur le maillage visible. On garde les derniers mètres du trajet en mémoire.
import * as THREE from './three.module.min.js';

export function createTracks(scene, halfWidth=1.81, halfTread=.29, axleExtent=2.25) {
  const capacity = 672, stride = 8; // deux quadrilatères par tronçon
  const positions = new Float32Array(capacity * stride * 3);
  const uv = new Float32Array(capacity * stride * 2);
  const indices = [];
  for (let i = 0; i < capacity * stride; i += 4) indices.push(i, i+1, i+2, i+2, i+1, i+3);
  const geom = new THREE.BufferGeometry();
  geom.setIndex(indices);
  const vertices = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const coords = new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', vertices); geom.setAttribute('uv', coords);

  const stamp = document.createElement('canvas');
  stamp.width = 64; stamp.height = 96;
  const ctx = stamp.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,.11)'; ctx.fillRect(4, 0, 56, 96);
  ctx.strokeStyle = 'rgba(0,0,0,.40)'; ctx.lineWidth = 9;
  for (let y = -24; y < 120; y += 24) {
    ctx.beginPath(); ctx.moveTo(5, y); ctx.lineTo(32, y+10); ctx.lineTo(59, y); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(stamp);
  texture.wrapT = THREE.RepeatWrapping;
  const material = new THREE.MeshBasicMaterial({map:texture, transparent:true, depthWrite:false,
    side:THREE.DoubleSide, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2});
  // L'odomètre est en mètres. Le GPU efface progressivement les 80 derniers mètres de la fenêtre.
  const distances = new THREE.BufferAttribute(new Float32Array(capacity*stride),1).setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('routeDistance',distances);
  const odometer={value:0};
  material.onBeforeCompile = shader => {
    shader.uniforms.odometer = odometer;
    shader.vertexShader = 'attribute float routeDistance; varying float trailMeter;\n' +
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n trailMeter=routeDistance;');
    shader.fragmentShader = 'uniform float odometer; varying float trailMeter;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.a *= 1.0-smoothstep(420.0,500.0,odometer-trailMeter);');
  };
  const mesh = new THREE.Mesh(geom,material);
  mesh.frustumCulled=false; mesh.renderOrder=1; scene.add(mesh);
  const point=new THREE.Vector3(), anchorHeading=new THREE.Vector3();
  const widths=[-halfWidth-halfTread,-halfWidth+halfTread,halfWidth-halfTread,halfWidth+halfTread];
  const repeatLength=.96*halfTread/.29;
  const anchor=widths.map(()=>new THREE.Vector3()), tip=widths.map(()=>new THREE.Vector3());
  const directions=new Float64Array(positions.length), groundIds=new Float64Array(capacity*stride);
  const versions=new Float64Array(capacity);
  let head,count,anchorMeter,sign,seenRevision,cursor,pending,lastPaint;
  function reset(){
    head=count=sign=cursor=pending=0; lastPaint=-1; seenRevision=-1;
    geom.setDrawRange(0,0);
  }
  function mark(attr,slot) {
    attr.addUpdateRange(slot*stride*attr.itemSize,stride*attr.itemSize);
    attr.needsUpdate=true;
  }
  function project(slot,ground,gridAt,force) {
    let changed=false;
    for(let i=slot*stride;i<(slot+1)*stride;i++) {
      point.fromArray(directions,i*3);
      const id=gridAt(point);
      if(!force && groundIds[i]===id) continue;
      groundIds[i]=id;
      point.multiplyScalar(ground(point)+.000035).sub(mesh.position);
      vertices.setXYZ(i,point.x,point.y,point.z); changed=true;
    }
    if(changed) mark(vertices,slot);
  }
  reset();
  return {reset,update(base,right,forward,ground,speed,meters,revision,gridAt) {
    odometer.value=meters;
    if(revision!==seenRevision){ seenRevision=revision; pending=count; }
    // Une nouvelle tuile ailleurs ne change pas la hauteur des traces ici.
    for(let i=0;i<3 && pending;i++,pending--) {
      const slot=cursor++%count;
      if(versions[slot]!==revision && meters-distances.getX(slot*stride+3)<500) {
        project(slot,ground,gridAt,false); versions[slot]=revision;
      }
    }
    if(!speed || meters===lastPaint) return;
    if(!count) mesh.position.copy(base);
    if(mesh.position.distanceToSquared(base)>1){
      mesh.position.copy(base);
      for(let i=0;i<count;i++) project(i,ground,gridAt,true);
    }
    const direction=Math.sign(speed);
    point.copy(base).addScaledVector(forward,-direction*axleExtent*.001);
    for(let i=0;i<4;i++) tip[i].copy(point).addScaledVector(right,widths[i]*.001).normalize();
    if(sign!==direction){
      // Ne pas relier deux essieux lors d'une marche arrière. Une courte manœuvre
      // peut réutiliser le tronçon en cours, sans évincer 500 m d'historique.
      if(sign && lastPaint-anchorMeter>=.8) head=(head+1)%capacity;
      sign=direction; anchorMeter=meters; anchorHeading.copy(forward);
      for(let i=0;i<4;i++) anchor[i].copy(tip[i]);
      lastPaint=meters; return;
    }
    if(meters-lastPaint<.18) return;
    for(let side=0;side<2;side++) for(let k=0;k<4;k++){
      const i=head*stride+side*4+k, end=k>=2, edge=k%2, j=side*2+edge;
      (end?tip[j]:anchor[j]).toArray(directions,i*3);
      const distance=end?meters:anchorMeter;
      distances.setX(i,distance);
      coords.setXY(i,edge,(anchorMeter/repeatLength)%1+(distance-anchorMeter)/repeatLength);
    }
    project(head,ground,gridAt,true); versions[head]=revision;
    mark(coords,head); mark(distances,head);
    count=Math.max(count,head+1); geom.setDrawRange(0,count*12);
    lastPaint=meters;
    const turning=anchorHeading.dot(forward)<.99985;
    if(meters-anchorMeter >= (turning ? .8 : 3.2)){
      head=(head+1)%capacity; anchorMeter=meters; anchorHeading.copy(forward);
      for(let i=0;i<4;i++) anchor[i].copy(tip[i]);
    }
  }};
}
