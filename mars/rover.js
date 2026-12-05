// Le modèle est en mètres, la scène de Mars en kilomètres. L'avant est vers -Z.
import * as THREE from './three.module.min.js';

import { createTracks } from './rover-tracks.js';

import { buildTransportBody } from './transporteur.js';

const LIGHT = {
  axles: [-2.25, 0, 2.25], halfWidth: 1.81, tireScale: 1, cruiseSpeed: 18, topSpeed: 40,
  accel: 11, boostAccel: 19, brake: 26, reverse: 8, steer: .55, steerRate: 3.1,
  chase: .017, zoomMin: .0065, zoomMax: .080, eyeHeight: 3.38, eyeForward: -.42,
  lookHeight: 2.2, lookAhead: 1, dial: [.55,2.98,-1.30], dialScale: 1
};
const HEAVY = {
  axles: [-10.5, -3.5, 3.5, 10.5], halfWidth: 4.65, tireScale: 3.75, cruiseSpeed: 26, topSpeed: 250/3.6,
  accel: 8, boostAccel: 14, brake: 20, reverse: 5, steer: .46, steerRate: 1.6,
  chase: .120, zoomMin: .026, zoomMax: .260, eyeHeight: 8.6, eyeForward: 10.9,
  lookHeight: 5.2, lookAhead: 2.5, dial: [-.64,8.12,-13.50], dialScale: 1.5
};

function buildLightBody({root,part,paint,ivory,orange,frame,rubber,rim,glass}) {
  function box(w, h, d, material, x, y, z) {
    return part(new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }
  // Sections successives du châssis : nez étroit, flancs inclinés et pont arrière.
  function hull(sections, material) {
    const pos = [], indices = [];
    for (const [z,w,bottom,top] of sections) {
      const corners = [[-w*.8,bottom],[w*.8,bottom],[w,bottom+.14],[w,top-.12],
        [w-.17,top],[-w+.17,top],[-w,top-.12],[-w,bottom+.14]];
      for (const [x,y] of corners) pos.push(x,y,z);
    }
    for (let j=0;j<sections.length-1;j++) for (let k=0;k<8;k++) {
      const a=j*8+k, b=j*8+(k+1)%8;
      indices.push(a,b,b+8,a,b+8,a+8);
    }
    const last=(sections.length-1)*8;
    for(let i=1;i<7;i++) indices.push(0,i+1,i,last,last+i,last+i+1);
    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices); geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.computeVertexNormals(); part(geo,material,0,0,0);
  }
  hull([[-3.14,.86,1.52,1.91],[-2.2,1.46,1.16,2.24],[1.84,1.48,1.21,2.24],[2.91,1.23,1.45,2.18]],ivory);
  hull([[-3.16,.85,1.83,2.07],[-1.42,1.28,2.12,2.42]],orange);
  hull([[1.27,1.18,2.18,2.86],[1.54,1.38,2.14,3.15],[2.15,1.38,2.17,3.15],[2.5,1.23,2.16,3.02]],ivory);
  const gold = paint(0xb68b49), blue = paint(0x283e66), lens = paint(0x141d2a);
  function strut(a, b, radius, material) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const mesh = part(new THREE.CylinderGeometry(radius, radius, delta.length(), 12), material, 0, 0, 0);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return mesh;
  }
  function hose(points, radius, material) {
    const curve = new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    part(new THREE.TubeGeometry(curve,24,radius,6,false),material,0,0,0);
  }
  const hubs = [], suspension = [];
  for(const sign of [-1,1]) {
    const x=sign*1.24;
    hose([[x,2.14,-1.44],[x,2.32,-1.16],[x,3.29,-.55],[x,3.51,-.22],
      [x,3.51,.64],[x,3.32,.93],[x,2.23,1.24]],.065,frame);
    strut([x,2.31,-.92],[x,2.67,.88],.045,rim);
    strut([x,3.42,.73],[x*.81,2.76,1.69],.065,orange);
    strut([x,2.36,1.17],[x,2.36,2.12],.19,gold);
    for(const z of [1.32,1.98]) strut([x,2.36,z],[x,2.36,z+.055],.202,frame);
    for(const z of [-2.25,0,2.25]) {
      const j=sign*1.60;
      hubs.push(strut([j-.07,0.8,z],[j+.07,0.8,z],.20,rim));
    }
  }
  strut([-1.24,3.51,.64],[1.24,3.51,.64],.07,frame);
  // Bras de prélèvement replié à bâbord : articulations, vérin et faisceau de câbles.
  const arm=[[-1.43,2.04,.91],[-1.7,2.79,-.56],[-1.68,2.63,-1.87],[-1.50,2.07,-2.61]];
  for(let i=0;i<arm.length-1;i++){
    strut(arm[i],arm[i+1],i===0?.12:.082,orange);
    const [x,y,z]=arm[i]; strut([x-.10,y,z],[x+.10,y,z],.17,frame);
    strut([x-.12,y,z],[x-.10,y,z],.105,rim);
  }
  strut([-1.57,2.05,.48],[-1.66,2.54,-.48],.06,frame);
  strut([-1.66,2.54,-.48],arm[1],.036,rim);
  hose(arm.map(([x,y,z])=>[x-.08,y+.11,z]),.027,rubber);
  for (const sign of [-1,1]) strut(arm[3],[-1.50+sign*.16,1.90,-2.81],.043,frame);
  // Le mât porte deux optiques avec bagues et pare-soleil.
  strut([-1,2.89,1.86],[-1,4.27,1.86],.105,rim);
  strut([-1,3.06,1.86],[-1,3.76,1.86],.136,frame);
  box(.79,.32,.44,ivory,-1,4.32,1.86);
  for(const x of [-1.22,-.78]){
    strut([x,4.32,1.67],[x,4.32,1.49],.144,frame);
    strut([x,4.32,1.49],[x,4.32,1.46],.105,glass);
  }
  for (const x of [-.65,.65]) {
    box(.48,.16,.12,frame,x,1.86,-3.14);
    for(const dx of [-.13,0,.13]) strut([x+dx,1.86,-3.18],[x+dx,1.86,-3.22],.053,ivory);
  }
  for (const x of [-1.57, 1.57]) {
    const pivot = [x, 1.69, -0.5], bogie = [x, 1.25, 0.96];
    const side = x < 0 ? 0 : 3;
    const mount = (xyz, wheel) => ({point: new THREE.Vector3(...xyz), rest: xyz[1], wheel});
    const rocker = mount(pivot, -1), hinge = mount(bogie, -2);
    for (const [a,b,radius,material] of [
      [rocker,mount([x,.73,-2.25],side),.13,ivory], [rocker,hinge,.14,orange],
      [hinge,mount([x,.73,0],side+1),.11,ivory], [hinge,mount([x,.73,2.25],side+2),.11,ivory]
    ]) {
      const mesh = strut(a.point.toArray(), b.point.toArray(), radius, material);
      suspension.push({a,b,mesh,side,length:a.point.distanceTo(b.point)});
    }
    box(0.23, 0.22, 1.6, gold, x, 1.9, 0.68);
  }
  // Plaques latérales bombées, trappes boulonnées et marquage de coque.
  const plate = document.createElement('canvas');
  plate.width = 768; plate.height = 192;
  const ink = plate.getContext('2d');
  ink.fillStyle = '#cbc3ab'; ink.fillRect(0,0,768,192);
  ink.fillStyle = '#384449'; ink.fillRect(14,15,740,162);
  ink.fillStyle = '#d1b16b'; ink.fillRect(21,25,10,140);
  ink.font='bold 80px sans-serif'; ink.fillStyle='#efe8cd'; ink.fillText('SATSKY',61,124);
  ink.fillStyle='#eda653'; ink.font='bold 58px monospace'; ink.fillText('01',591,120);
  for(const x of [44,724]) for(const y of [37,155]) {
    ink.beginPath(); ink.arc(x,y,5,0,2*Math.PI); ink.fill();
  }
  const plateMat=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(plate)});
  for(const side of [-1,1]) {
    part(new THREE.PlaneGeometry(1.43,.36),plateMat,side*1.488,1.9,.26).rotation.y=side*Math.PI/2;
    for(const z of [-1.25,1.35]) {
      box(.12,.42,.71,frame,side*1.485,1.91,z);
      for(let j=0;j<5;j++) box(.14,.037,.60,rim,side*1.49,1.76+j*.071,z);
    }
    hose([[side*1.2,2.38,-1.1],[side*1.51,2.38,-1.35],
      [side*1.57,2.16,-1.65],[side*1.48,1.96,-1.85]],.032,rubber);
  }
  // Rangées de cellules sur la plage arrière, tête stéréo et antenne parabolique.
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++)
    box(0.39, 0.035, 0.32, blue, (i - 2.5) * 0.43, 3.18, 1.85 + (j - 1) * 0.35);

  strut([1, 3.13, 1.9], [1, 3.6, 1.9], 0.055, frame);
  const dish = part(new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.18, 0.024),
    new THREE.Vector2(0.38, 0.09), new THREE.Vector2(0.52, 0.18)
  ], 24), ivory.clone(), 1, 3.6, 1.9);
  dish.material.side = THREE.DoubleSide;
  dish.rotation.x = -0.55;
  strut([1, 3.6, 1.9], [1, 3.98, 1.67], 0.025, gold);
  box(0.86, 0.15, 0.8, frame, 0, 2.38, 0.24);
  box(0.86, 0.7, 0.16, frame, 0, 2.75, 0.58);
  const column = new THREE.Group(), handwheel = new THREE.Group();
  column.position.set(0,2.80,-0.84); column.rotation.x = -0.53;
  root.add(column); column.add(handwheel);
  part(new THREE.TorusGeometry(0.245,0.024,8,32),frame,0,0,0,handwheel);
  part(new THREE.BoxGeometry(0.44,0.036,0.065),rim,0,0,0,handwheel);
  strut([.55,2.33,-1.34],[.55,2.88,-1.37],.055,frame);
  for (const x of [-0.62, 0.62]) box(0.18, 0.08, 0.045, orange, x, 2.65, -0.79);

  // Plaque arrière, ouïes du radiateur et connecteurs de service.
  box(2.42, 0.66, 0.07, frame, 0, 2.66, 2.49);
  for (let i = 0; i < 7; i++)
    box(1.34, 0.037, 0.12, rim, -0.38, 2.40 + i * 0.078, 2.56);
  for (const x of [0.61, 0.94])
    strut([x, 2.7, 2.52], [x, 2.7, 2.6], 0.095, gold);
  for (const x of [-1.24, 1.24]) {
    box(0.24, 0.12, 0.11, orange, x, 2.12, 2.86);
    strut([x, 2.24, 1.28], [x, 2.85, 1.66], 0.045, rim);
  }
  return {hubs,suspension,handwheel};
}

export function createRover(scene, type = 'light') {
  const heavy = type === 'heavy', spec = heavy ? HEAVY : LIGHT;
  const {axles, halfWidth, tireScale} = spec;
  const wheelCount = axles.length*2, extent = axles[axles.length-1];
  const pitchDenom = 2*axles.reduce((sum,z)=>sum+z*z,0);
  const tracks = createTracks(scene,halfWidth,.29*tireScale,extent);
  const root = new THREE.Group();
  scene.add(root);
  root.visible = false;
  root.scale.setScalar(0.001);
  const paint = color => new THREE.MeshLambertMaterial({ color: new THREE.Color(color).convertLinearToSRGB() });
  const ivory = paint(0xe4ddca), orange = paint(0xe17a34), frame = paint(0x38414a);
  const rubber = paint(0x242931), rim = paint(0xbab9ad), glass = paint(0x446578);
  function part(geometry, material, x, y, z, parent = root) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const bodyParts = {root,part,paint,ivory,orange,frame,rubber,rim,glass};
  const {hubs,suspension,handwheel} = heavy ? buildTransportBody(bodyParts) : buildLightBody(bodyParts);
  const dial = document.createElement('canvas');
  dial.width=384; dial.height=160;
  const ctx=dial.getContext('2d'), texture=new THREE.CanvasTexture(dial);
  part(new THREE.PlaneGeometry(.76*spec.dialScale,.32*spec.dialScale),
    new THREE.MeshBasicMaterial({map:texture}), ...spec.dial);
  part(new THREE.BoxGeometry(.81*spec.dialScale,.37*spec.dialScale,.10),frame,spec.dial[0],spec.dial[1],spec.dial[2]-.07);
  let reading;
  function showSpeed(speed) {
    const kmh=Math.round(Math.abs(speed)*3.6), value=(speed < -0.14 ? 'R ' : '') + kmh;
    if (reading === value) return;
    reading=value;
    ctx.fillStyle='#102225'; ctx.fillRect(0,0,384,160);
    ctx.textAlign='right'; ctx.fillStyle='#effbd5'; ctx.font='bold 98px monospace'; ctx.fillText(value,266,126);
    ctx.fillStyle='#9fb5a4'; ctx.font='24px sans-serif'; ctx.fillText('km/h',358,123);
    ctx.fillStyle='#ffae57'; ctx.fillRect(16,144,352*Math.min(kmh/(spec.topSpeed*3.6),1),5);
    texture.needsUpdate=true;
  }
  const wheels = [];
  const tire = new THREE.LatheGeometry([[.001,-.285],[.49,-.285],[.65,-.26],[.715,-.19],[.73,-.12],[.73,.12],[.715,.19],[.65,.26],[.49,.285],[.001,.285]].map(([r,y])=>new THREE.Vector2(r,y)),40);
  const treadPairs = heavy ? 23 : 12;
  const lug = new THREE.BoxGeometry(.31, .065, heavy ? .12 : .065);
  const hub = new THREE.CylinderGeometry(0.37, 0.37, 0.605, 24);
  const spoke = new THREE.BoxGeometry(.045,.97,.055);
  const sideRing = new THREE.TorusGeometry(.44,.033,6,36);
  const wheelMat = heavy ? paint(0x48413b) : rubber;
  for (const side of [-1, 1]) {

    for (const z of axles) {
      const axle = new THREE.Group();
      const knuckle = new THREE.Group();
      knuckle.position.set(side * halfWidth, 0.73*tireScale, z);
      axle.scale.setScalar(tireScale);
      root.add(knuckle); knuckle.add(axle);
      for (const [shape, mat] of [[tire, wheelMat], [hub, heavy ? frame : rim]]) {
        part(shape, mat, 0, 0, 0, axle).rotation.z = Math.PI / 2;
      }
      if (heavy) {
        part(sideRing,rim,side*.285,0,0,axle).rotation.y=Math.PI/2;
      } else {
        for(let i=0;i<5;i++) part(spoke,rim,side*.292,0,0,axle).rotation.x=i*Math.PI/5;
      }
      part(new THREE.CylinderGeometry(.17,.17,.08,16),orange,side*.31,0,0,axle).rotation.z=Math.PI/2;
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4;
        part(new THREE.CylinderGeometry(.032,.032,.025,6),heavy ? rim : frame,side*.311,.265*Math.cos(a),.265*Math.sin(a),axle).rotation.z=Math.PI/2;
      }
      const treads = new THREE.InstancedMesh(lug, wheelMat, 2*treadPairs);
      const tread = new THREE.Object3D();
      for (let i = 0; i < treadPairs; i++) for (const half of [-1, 1]) {
        const angle = i * 2 * Math.PI / treadPairs;
        tread.position.set(half * 0.138, 0.727 * Math.cos(angle), 0.727 * Math.sin(angle));
        tread.rotation.set(angle, half * 0.32, 0);
        tread.updateMatrix();
        treads.setMatrixAt(i * 2 + (half + 1) / 2, tread.matrix);
      }
      axle.add(treads);
      wheels.push({axle, knuckle});
    }
  }
  const fill = new THREE.AmbientLight(0xfff2e8, 1.75);
  const light = new THREE.DirectionalLight(0xfff0d7, 2.8);
  light.position.set(-5, 9, -4);
  root.add(fill, light, light.target);

  const v = () => new THREE.Vector3();
  const base = v(), forward = v(), right = v(), normal = v(), sample = v(), aim = v(), camUp = v();
  // Ombre diffuse du châssis et contacts des pneus. La grille épouse le sol affiché.
  const shade = document.createElement('canvas');
  shade.width = shade.height = 128;
  const brush = shade.getContext('2d');
  function blot(x,y,w,h,alpha) {
    brush.save(); brush.translate(x,y); brush.scale(w,h);
    const gradient = brush.createRadialGradient(0,0,0,0,0,1);
    gradient.addColorStop(0,'rgba(0,0,0,'+alpha+')'); gradient.addColorStop(1,'transparent');
    brush.fillStyle=gradient; brush.fillRect(-1,-1,2,2); brush.restore();
  }
  blot(64,64,61,62,.49);
  const shadowWidth=2*(halfWidth+1.19*tireScale), shadowLength=2*(extent+1.75*tireScale);
  for (const side of [-1,1]) for (const z of axles)
    blot(64+side*halfWidth/shadowWidth*128,64+z/shadowLength*128,10,9,.63);
  const shadowGeom=new THREE.PlaneGeometry(shadowWidth*.001,shadowLength*.001,4,2*(axles.length-1));
  const shadow=new THREE.Mesh(shadowGeom,new THREE.MeshBasicMaterial({
    map:new THREE.CanvasTexture(shade),transparent:true,depthWrite:false,side:THREE.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
  }));
  scene.add(shadow); shadow.visible=false; shadow.frustumCulled=false;
  const shadowPos=shadowGeom.getAttribute('position'), shadowUV=shadowGeom.getAttribute('uv');
  const heights = new Float64Array(wheelCount), travel = new Float64Array(wheelCount);
  const localUp = new THREE.Vector3(0,1,0), filteredUp = v();
  function placeShadow() {
    shadow.position.copy(base); shadow.visible=true;
    // Interpolation des six contacts déjà mesurés : aucune lecture du relief pour l'ombre.
    for(let i=0;i<shadowPos.count;i++){
      const x=(shadowUV.getX(i)-.5)*shadowWidth, z=(.5-shadowUV.getY(i))*shadowLength;
      const t=THREE.MathUtils.clamp((x+halfWidth)/(2*halfWidth),0,1);
      const row=THREE.MathUtils.clamp((z+extent)/(axles[1]-axles[0]),0,axles.length-1), j=Math.min(axles.length-2,Math.floor(row));
      const mix=THREE.MathUtils.lerp;
      const y=mix(mix(travel[j],travel[j+1],row-j),mix(travel[j+axles.length],travel[j+axles.length+1],row-j),t);
      sample.set(x*.001,(y+.016)*.001,z*.001).applyQuaternion(root.quaternion);
      shadowPos.setXYZ(i,sample.x,sample.y,sample.z);
    }
    shadowPos.needsUpdate=true;
  }
  const matrix = new THREE.Matrix4();
  const rover = {
    displayRoot: root,
    dustScale: tireScale,
    dustContacts(sources) {
      // L'essieu qui laisse le sillage change quand la marche s'inverse.
      const axle = this.speed < 0 ? 0 : axles.length - 1;
      for (let side = 0; side < 2; side++) {
        sources[side].set(side ? halfWidth : -halfWidth, travel[side * axles.length + axle], axles[axle])
          .multiplyScalar(.001).applyQuaternion(root.quaternion).add(base);
      }
    },
    cruise: 0, odometer: 0, stableHorizon: false, cockpit: false, speed: 0, steering: 0, distance: 0.014, yaw: 0, pitch: 0,
    start() { this.odometer=0; this.cruise=0; filteredUp.set(0,0,0); tracks.reset(); showSpeed(0); this.steering=0; this.distance=spec.chase; root.visible = true; this.cockpit = false; this.speed = this.pitch = 0; this.yaw = -0.55; },
    stop() { this.cruise=0; tracks.reset(); shadow.visible=false; root.visible = false; this.speed = 0; },
    toggle() { this.cockpit = !this.cockpit; this.pitch = 0; this.yaw = this.cockpit ? 0 : -0.55; },
    zoom(factor) {
      this.distance=THREE.MathUtils.clamp(this.distance*factor,spec.zoomMin,spec.zoomMax);
    },
    toggleCruise() {
      this.cruise = this.cruise || this.speed < 0.3 ? 0 : this.speed;
    },
    drive(dt, up, heading, radius, throttle, steer, boost, brake) {
      if (brake || throttle < 0) this.cruise=0;
      const manual = throttle >= 0 ? Math.min(throttle,1)*(boost ? spec.topSpeed : spec.cruiseSpeed) : Math.max(throttle,-1)*spec.reverse;
      const target = brake ? 0 : this.cruise || manual;
      const braking = !target || target*this.speed < 0 || Math.abs(target)<Math.abs(this.speed);
      const change = (braking ? spec.brake : boost ? spec.boostAccel : spec.accel)*dt;
      this.speed += THREE.MathUtils.clamp(target-this.speed,-change,change);
      showSpeed(this.speed);
      const limit = spec.steer / (1 + (Math.abs(this.speed)/(heavy ? 12 : 3.5))**1.2);
      this.steering += (steer*limit-this.steering)*(1-Math.exp(-dt*spec.steerRate));
      handwheel.rotation.z = -this.steering*2.7;
      const distance = this.speed * dt, curvature=Math.tan(this.steering)/extent;
      this.odometer += Math.abs(distance);
      heading.applyAxisAngle(up,-distance*curvature);
      const axis = right.crossVectors(up, heading).normalize();
      const angle = distance / (radius * 1000);
      heading.applyAxisAngle(axis, angle).normalize();
      up.applyAxisAngle(axis, angle).normalize();
      for (const {axle,knuckle} of wheels) {
        const {x,z}=knuckle.position;
        // La roue intérieure décrit un cercle plus court. L'essieu arrière braque à l'opposé.
        knuckle.rotation.y=Math.atan2(z*curvature,1-x*curvature);
        axle.rotation.x-=distance*Math.hypot(1-x*curvature,z*curvature)/(.73*tireScale);
      }
    },
    pose(up, heading, ground, pos, quat, rolling=false, dt=0, terrainRevision=0, gridAt=null) {
      base.copy(up).multiplyScalar(ground(up));
      right.crossVectors(heading, up).normalize();
      const radius = base.length();
      let mean=0, pitch=0, roll=0;
      for(let i=0;i<wheelCount;i++) {
        const {x,z}=wheels[i].knuckle.position;
        sample.copy(base).addScaledVector(right,x*.001).addScaledVector(heading,-z*.001);
        const h=(ground(sample)-radius)*1000;
        heights[i]=h; mean+=h/wheelCount;
        pitch-=h*z/pitchDenom; roll+=h*x/(wheelCount*halfWidth**2);
      }
      base.addScaledVector(up,mean*.001);
      normal.copy(up).addScaledVector(heading, -pitch).addScaledVector(right, -roll).normalize();
      forward.copy(heading).addScaledVector(up, pitch).normalize();
      right.crossVectors(forward, normal).normalize();
      root.position.copy(base);
      root.quaternion.setFromRotationMatrix(matrix.makeBasis(right, normal, sample.copy(forward).negate()));
      for(let i=0;i<wheelCount;i++) {
        const {x,z}=wheels[i].knuckle.position;
        travel[i]=THREE.MathUtils.clamp((heights[i]-mean+z*pitch-x*roll)*normal.dot(up),-.55*tireScale,.55*tireScale);
        wheels[i].knuckle.position.y=.73*tireScale+travel[i]; hubs[i].position.y=.8*tireScale+travel[i];
      }
      for(const {a,b,side,mesh,length} of suspension) {
        for(const m of [a,b]) m.point.y=m.rest+(m.wheel>=0 ? travel[m.wheel] :
          m.wheel===-2 ? (travel[side+1]+travel[side+2])*.5 : 0);
        sample.subVectors(b.point,a.point);
        mesh.scale.y=sample.length()/length;
        mesh.position.copy(a.point).lerp(b.point,.5);
        mesh.quaternion.setFromUnitVectors(localUp,sample.normalize());
      }
      if (rolling) {
        tracks.update(base,right,forward,ground,this.speed,this.odometer,terrainRevision,gridAt);
        placeShadow();
      } else shadow.visible=false;
      camUp.copy(normal);
      aim.copy(forward).applyAxisAngle(normal, this.yaw);
      if (this.cockpit) {
        if (!filteredUp.lengthSq() || !dt) filteredUp.copy(normal);
        filteredUp.lerp(this.stableHorizon ? up : normal,1-Math.exp(-dt*5)).normalize();
        camUp.copy(this.stableHorizon ? up : filteredUp);
        aim.copy(heading).addScaledVector(camUp,-heading.dot(camUp)).normalize().applyAxisAngle(camUp,this.yaw);
        pos.copy(base).addScaledVector(normal, spec.eyeHeight*.001).addScaledVector(forward, spec.eyeForward*.001);
        right.crossVectors(aim, camUp).normalize();
        aim.applyAxisAngle(right, this.pitch - 0.065).add(pos);
      } else {
        const elevation = 0.32 + this.pitch;
        pos.copy(base).addScaledVector(normal, spec.lookHeight*.001 + this.distance * Math.sin(elevation))
          .addScaledVector(aim, -this.distance * Math.cos(elevation));
        pos.setLength(Math.max(pos.length(), ground(pos) + 0.001));
        // Viser un peu au-dessus du véhicule garde la route et les crêtes dans le cadre.
        aim.copy(base).addScaledVector(normal, spec.lookHeight*.001 + 0.14*this.distance).addScaledVector(forward, spec.lookAhead*.001);
      }
      quat.setFromRotationMatrix(matrix.lookAt(pos, aim, camUp));
    }
  };
  return rover;
}
