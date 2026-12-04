// Transporteur d'expédition : dimensions en mètres, avant vers -Z.
import * as THREE from './three.module.min.js';

export function buildTransportBody({root, part, paint, ivory, orange, frame, rim, rubber}) {
  const cream = paint(0xc3b89e), red = paint(0x9a4537), ochre = paint(0xd5a133);
  const windowMat = paint(0x354953), trim = paint(0x655a4e);
  // Texture de panneaux peints : joints, rivets et poussière ; calculée une fois au garage.
  const metal = document.createElement('canvas');
  metal.width=metal.height=256;
  const g=metal.getContext('2d');
  g.fillStyle='#efe8dc'; g.fillRect(0,0,256,256);
  let seed=7621;
  function noise(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  for(let i=0;i<2700;i++){
    const x=noise()*256,y=noise()*256;
    g.fillStyle=i%3?'rgba(75,55,42,.13)':'rgba(255,244,215,.6)';
    g.fillRect(x,y,noise()*2.9+.35,noise()*1.7+.3);
  }
  g.strokeStyle='rgba(65,51,39,.32)'; g.lineWidth=1.3; g.strokeRect(2,2,252,252);
  for(const x of [6,128,250]) for(const y of [6,250]){
    g.fillStyle='#a19889';g.fillRect(x-1,y-1,3,3);g.fillStyle='#e2d9c8';g.fillRect(x,y,1,1);
  }
  const plating=new THREE.CanvasTexture(metal);
  plating.wrapS=plating.wrapT=THREE.RepeatWrapping;plating.repeat.set(.32,.32);
  const shell=ivory.clone(); shell.map=plating;
  const rearPaint=cream.clone(); rearPaint.map=plating;
  const lamps = new THREE.MeshBasicMaterial({color:0xffe6af});
  const cube = new THREE.BoxGeometry(), tube = new THREE.CylinderGeometry(1,1,1,16);
  const batches = new Map(), transform = new THREE.Object3D();
  const axis = new THREE.Vector3(0,1,0), delta = new THREE.Vector3();
  // Une seule commande de dessin pour toutes les pièces identiques d'une même peinture.
  function instance(shape, mat) {
    const key = shape.id + '/' + mat.id;
    if (!batches.has(key)) batches.set(key,{shape,mat,poses:[]});
    transform.updateMatrix();
    batches.get(key).poses.push(transform.matrix.clone());
  }
  function box(x,y,z,w,h,d,mat,rx=0,rz=0) {
    transform.position.set(x,y,z); transform.scale.set(w,h,d); transform.rotation.set(rx,0,rz);
    instance(cube,mat);
  }
  function rod(a,b,r,mat) {
    delta.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    transform.scale.set(r,delta.length(),r);
    transform.position.set((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);
    transform.quaternion.setFromUnitVectors(axis,delta.normalize()); instance(tube,mat);
  }
  // Caissons étanches aux angles abattus, avec un joint sombre entre les modules.
  function module(x,y,z,w,h,d,cut,material) {
    const shape = new THREE.Shape();
    const points = [[-w/2+cut,0],[w/2-cut,0],[w/2,cut],[w/2,h-cut],
      [w/2-cut,h],[-w/2+cut,h],[-w/2,h-cut],[-w/2,cut]];
    points.forEach(([px,py],i)=>i ? shape.lineTo(px,py) : shape.moveTo(px,py)); shape.closePath();
    const mesh = part(new THREE.ExtrudeGeometry(shape,{depth:d,bevelEnabled:true,bevelThickness:.14,
      bevelSize:.11,bevelSegments:1}),material,x,y,z-d/2);
    return mesh;
  }
  box(0,3.8,.1,7.3,1.35,27.7,frame);
  module(0,4.35,-8.7,9.3,2.85,11.8,.65,shell);
  module(0,4.35,1.15,8.0,4.05,7.25,.65,rearPaint);
  module(0,4.4,9.75,8.45,3.55,9.35,.72,shell);
  box(0,5.75,-2.36,7.95,2.75,.48,rubber);
  box(0,5.95,4.97,7.75,2.75,.43,rubber);
  // Passerelle vitrée : le pare-brise penche vers le toit. Depuis le siège on voit à travers.
  module(0,9.63,-9.6,9.0,.62,8.0,.21,rearPaint);
  box(0,8.47,-5.62,8.25,2.50,.24,trim);
  const glassShape = new THREE.PlaneGeometry(1,1);
  function pane(x,y,z,w,h,ry,rx=0) {
    const m=part(glassShape,windowMat,x,y,z);
    m.rotation.order='YXZ'; m.rotation.set(rx,ry,0,'YXZ'); m.scale.set(w,h,1);
  }
  for(const x of [-2.94,0,2.94]) {
    pane(x,8.49,-13.68,2.82,2.45,Math.PI,-.31);
    box(x,7.28,-14.03,2.83,.16,.29,frame);
  }
  for(const x of [-4.47,-1.47,1.47,4.47])
    rod([x,7.23,-14.08],[x*.985,9.74,-13.28],.105,frame);
  for(const side of [-1,1]) {
    for(const z of [-11.55,-8.08]) pane(4.44*side,8.47,z,3.33,2.31,side*Math.PI/2);
    for(const z of [-13.25,-9.82,-6.32]) box(4.43*side,8.45,z,.23,2.55,.16,ivory);
    // Pont de circulation, garde-corps et échelle à échelons rapprochés.
    box(side*4.38,6.12,2.38,1.0,.18,12.4,frame);
    for(const z of [-3.72,-1.29,1.14,3.57,6,8.44])
      rod([side*4.78,6.16,z],[side*4.78,7.33,z],.063,ochre);
    for(const y of [6.68,7.32]) rod([side*4.78,y,-3.72],[side*4.78,y,8.44],.052,ochre);
    for(const z of [-7.58,-6.62]) rod([side*5.25,2.12,z],[side*5.25,8.15,z],.09,ochre);
    for(let i=0;i<16;i++) rod([side*5.25,2.25+i*.35,-7.58],[side*5.25,2.25+i*.35,-6.62],.065,ochre);
    box(side*4.61,6.0,-7.12,1.25,.17,1.24,frame);
    for(const z of [-2.0,.24,2.48]){
      box(side*4.09,7.30,z,.16,1.42,1.88,trim);
      box(side*4.20,7.34,z,.15,1.24,1.72,cream);
      box(side*4.30,7.39,z+.59,.08,.28,.068,frame);
    }
    for(const z of [-10.5,-3.5,3.5,10.5]){
      box(side*4.55,5.83,z,2.65,.29,4.62,trim);
      box(side*4.55,5.68,z-2.22,2.6,.29,.45,cream,-.28);
      box(side*4.55,5.68,z+2.22,2.6,.29,.45,cream,.28);
    }
    for(const z of [6.45,11.88]) {
      box(side*4.20,6.21,z,.25,1.76,3.48,frame);
      for(let j=0;j<7;j++) box(side*4.36,5.52+j*.22,z,.13,.084,3.2,trim);
    }
  }
  // Toit de cabine : deux trappes circulaires, barres de prise et échangeur sous carénage.
  for(const x of [-2.15,2.15]){
    rod([x,10.38,-9.6],[x,10.55,-9.6],1.28,trim);
    rod([x,10.55,-9.6],[x,10.61,-9.6],1.16,cream);
    box(x,10.68,-9.55,.61,.09,.11,frame);
  }
  box(0,10.42,-6.64,4.6,.24,1.20,frame);
  for(let i=0;i<11;i++) box(-2.04+i*.40,10.57,-6.64,.15,.13,1.07,rim);
  for(const x of [-3.35,3.35]){
    rod([x,9.40,-6.1],[x,10.97,-6.1],.10,frame);
    box(x,11.05,-6.1,.54,.24,.43,red);
  }
  // Réservoirs isolés, brides, tuyauteries et dôme radio sur le pont arrière.
  for(const x of [-2.16,2.16]) {
    rod([x,9.0,5.8],[x,9.0,13.3],1.16,cream);
    for(const z of [6.15,9.6,12.95]) rod([x,9,z],[x,9,z+.22],1.22,red);
    for(const z of [5.88,13.23]) {
      const dome=part(new THREE.SphereGeometry(1.15,20,10),cream,x,9,z); dome.scale.z=.45;
    }
  }
  rod([0,8.5,.9],[0,9.14,.9],1.5,trim);
  part(new THREE.SphereGeometry(1.46,24,12,0,2*Math.PI,0,Math.PI/2),ivory,0,9.12,.9);
  for(const [x,z,height] of [[-2.7,-1.25,13.9],[-2.25,-.8,12.1],[2.5,3.8,11.8]]) {
    rod([x,8.33,z],[x,height-1.6,z],.094,frame);
    rod([x,height-1.6,z],[x,height,z],.038,rim);
    box(x,height,z,.14,.12,.14,orange);
  }
  // Rampe de phares et treuil avant, porte de chargement à l'arrière.
  for(const x of [-2.75,0,2.75]){
    box(x,10.16,-13.50,2.20,.46,.58,frame);
    for(let i=0;i<5;i++) box(x+(i-2)*.37,10.16,-13.81,.28,.22,.025,lamps);
  }
  box(0,4.62,-14.72,7.3,.62,.65,trim);
  rod([-1.07,5.03,-15],[1.07,5.03,-15],.38,frame);
  for(const x of [-3.4,3.4]) {
    box(x,5.72,-14.75,1.38,.55,.49,frame);
    box(x,5.72,-15.01,1.12,.28,.025,lamps);
  }
  box(0,6.17,14.54,5.04,2.64,.18,trim);
  for(let i=0;i<8;i++) box(0,5.1+i*.30,14.66,4.73,.11,.08,cream);
  for(const x of [-3.65,3.65]) box(x,5.05,14.62,.73,.22,.09,red);

  // Pochoir sur les flancs : trappe, hachures et échelle donnent une taille lisible à distance.
  const label=document.createElement('canvas'); label.width=768; label.height=224;
  const ink=label.getContext('2d'); ink.fillStyle='#cec3a7';ink.fillRect(0,0,768,224);
  ink.fillStyle='#71392b'; ink.fillRect(0,0,768,18);
  ink.font='bold 96px sans-serif';ink.fillText('ARÈS',32,128);
  ink.font='bold 33px monospace';ink.fillStyle='#353b38';ink.fillText('TRANSPORTEUR   /   08',38,188);
  for(let i=0;i<4;i++){ink.fillStyle='#984836';ink.beginPath();ink.moveTo(500+i*58,42);
    ink.lineTo(530+i*58,42);ink.lineTo(476+i*58,126);ink.lineTo(446+i*58,126);ink.fill();}
  const decal=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(label)});
  for(const side of [-1,1]){
    const m=part(glassShape,decal,side*4.79,5.97,-9.97);m.scale.set(6.7,1.95,1);m.rotation.y=side*Math.PI/2;
  }
  // Le tableau de bord reste sous le pare-brise depuis la place du conducteur.
  box(0,7.45,-13.05,7.4,.43,1.36,frame);
  box(-.64,7.77,-13.59,.66,.41,.13,trim);
  for(const x of [-.85,-1.16,-1.47,1.74,2.05]) box(x,7.70,-12.58,.2,.08,.23,ochre);
  const handwheel=new THREE.Group(); handwheel.position.set(0,7.96,-12.13);root.add(handwheel);
  part(new THREE.TorusGeometry(.35,.036,10,36),frame,0,0,0,handwheel);
  part(new THREE.BoxGeometry(.61,.055,.08),rim,0,0,0,handwheel);
  for(const {shape,mat,poses} of batches.values()){
    const mesh=new THREE.InstancedMesh(shape,mat,poses.length);
    poses.forEach((pose,i)=>mesh.setMatrixAt(i,pose));root.add(mesh);
  }
  const hubs=[],suspension=[];
  for(const side of [-1,1]) for(const z of [-10.5,-3.5,3.5,10.5]){
    const x=side*4.65;
    const hub=part(new THREE.CylinderGeometry(.56,.56,.77,16),trim,x-side*.87,3,z);
    hub.rotation.z=Math.PI/2;hubs.push(hub);
    const a={point:new THREE.Vector3(x-side*1.35,4.0,z+1.48),rest:4,wheel:-1};
    const b={point:new THREE.Vector3(x-side*.77,2.74,z),rest:2.74,wheel:hubs.length-1};
    const length=a.point.distanceTo(b.point);
    const mesh=part(new THREE.CylinderGeometry(.26,.26,length,10),ochre,0,0,0);
    suspension.push({a,b,mesh,length});
  }
  return {hubs,suspension,handwheel};
}
