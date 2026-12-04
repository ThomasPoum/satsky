// Alizé, avion d'exploration fictif. La maquette est en mètres, la planète en kilomètres.
import * as THREE from './three.module.min.js';

const clamp = THREE.MathUtils.clamp;
const rad = Math.PI / 180;
const white = 0xe7e1d1, orange = 0xe37738, teal = 0x25646a, metal = 0x687579, dark = 0x25343c;
const glass = 0x497888;

// Assemble les pièces fixes en un seul maillage coloré par vue.
function modelBuilder() {
  const pos = [], normals = [], colors = [], color = new THREE.Color();
  function add(shape, paint, at = [0, 0, 0], rotation = [0, 0, 0]) {
    shape.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    shape.translate(...at);
    color.setHex(paint).convertLinearToSRGB();
    const points = shape.attributes.position, norm = shape.attributes.normal;
    const count = shape.index ? shape.index.count : points.count;
    for (let i = 0; i < count; i++) {
      const k = shape.index ? shape.index.getX(i) : i;
      pos.push(points.getX(k), points.getY(k), points.getZ(k));
      normals.push(norm.getX(k), norm.getY(k), norm.getZ(k));
      colors.push(color.r, color.g, color.b);
    }
    shape.dispose();
  }
  function skin(a, b, c, d, paint) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    geo.computeVertexNormals(); add(geo, paint);
  }
  function box(at, size, paint, rotation) {
    add(new THREE.BoxGeometry(...size), paint, at, rotation);
  }
  function beam(a, b, radius, paint) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const dir = end.clone().sub(start);
    const geo = new THREE.CylinderGeometry(radius, radius, dir.length(), 8);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    add(geo, paint, start.lerp(end, .5).toArray());
  }
  function mesh() {
    const geo = new THREE.BufferGeometry();
    for (const [name, values] of [['position', pos], ['normal', normals], ['color', colors]])
      geo.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
    return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}));
  }
  return { add, skin, box, beam, mesh };
}

function buildAirframe() {
  const m = modelBuilder();
  // Couples du fuselage : profondeur, demi-largeur, bas et haut.
  const stations = [[-8.8,.12,-.12,.06],[-7.4,.74,-.48,.46],[-4.8,1.43,-.93,.78],
    [-1.4,1.68,-1.02,.92],[1.9,1.48,-.88,1.0],[5.3,.86,-.48,.81],[8.6,.24,.14,.53]];
  function ring([z,w,b,t]) {
    return [[-w*.68,t,z],[w*.68,t,z],[w,t*.38,z],[w*.91,b*.65,z],[w*.58,b,z],
      [-w*.58,b,z],[-w*.91,b*.65,z],[-w,t*.38,z]];
  }
  for (let i = 1; i < stations.length; i++) {
    const a = ring(stations[i-1]), b = ring(stations[i]);
    for (let j = 0; j < a.length; j++) {
      const k = (j+1) % a.length;
      m.skin(a[j], b[j], b[k], a[k], [white,white,teal,metal,dark,metal,teal,white][j]);
    }
  }
  m.box([0,.33,8.6],[.39,.31,.06],teal);
  // Verrière panoramique à panneaux et montants.
  const roof = [[-5.8,.67,.67,.90],[-4.35,1.12,.8,1.77],[-2.25,1.22,.91,2.01],[-.65,.91,.94,1.68],[.2,.56,.95,1.0]];
  for (let i = 1; i < roof.length; i++) {
    const [z,w,b,t] = roof[i-1], [Z,W,B,T] = roof[i];
    for (const side of [-1,1]) {
      const a=[side*w,b,z], c=[side*w*.58,t,z], d=[side*W*.58,T,Z], e=[side*W,B,Z];
      m.skin(a,c,d,e,i===1 ? 0x84a8ae : glass); m.beam(c,d,.045,metal); m.beam(a,e,.06,teal);
      if (i < roof.length - 1) m.beam(d,e,.052,metal);
    }
    m.skin([-w*.58,t,z],[w*.58,t,z],[W*.58,T,Z],[-W*.58,T,Z],0x7697a0);
  }
  // Longues ailes d'observation à dièdre, extrémités orange et nacelles jumelles.
  for (const s of [-1,1]) {
    const sections = [[1.05,.08,-3.15,3.8],[3.6,.13,-2.36,3.82],[8.5,.57,-.77,3.72],
      [10.8,.9,.42,3.67],[11.28,.97,.68,3.66],[12.32,1.22,1.31,3.55],[13.2,1.83,2.55,3.39]];
    for (let i=1; i<sections.length; i++) {
      const section = ([x,y,lead,tail]) => [[s*x,y,lead],[s*x,y+.19,lead+(tail-lead)*.29],
        [s*x,y,tail],[s*x,y-.13,lead+(tail-lead)*.30]];
      const a=section(sections[i-1]), b=section(sections[i]);
      const paints=[white,white,metal,metal];
      if (i===4 || i===6) paints.fill(orange);
      if (i===5) paints[0]=teal;
      for(let j=0;j<4;j++) m.skin(a[j],a[(j+1)%4],b[(j+1)%4],b[j],paints[j]);
    }
    m.skin([s*4,.31,2.92],[s*9,.74,2.92],[s*9,.71,3.19],[s*4,.27,3.36],teal);
    const x=s*2.85;
    function nacelle(z, front, rear, length, paint) {
      m.add(new THREE.CylinderGeometry(rear,front,length,20),paint,[x,-.32,z],[Math.PI/2,0,0]);
    }
    nacelle(.15,.83,1.01,2.4,white); nacelle(2.07,1.01,.71,1.45,metal);
    nacelle(-1.14,.86,.84,.18,orange); nacelle(-1.245,.68,.68,.06,dark);
    nacelle(2.88,.72,.69,.22,teal); nacelle(3.005,.54,.54,.04,dark);
    nacelle(3.034,.32,.32,.025,0xd18c52);
    m.beam([s*.65,.35,4.0],[s*1.65,2.65,7.15],.125,metal);
    m.skin([s*.65,.35,3.8],[s*1.62,2.72,6.83],[s*1.7,2.82,8.15],[s*.77,.55,7.91],teal);
    m.skin([s*1.51,2.40,6.5],[s*1.62,2.73,6.82],[s*1.7,2.83,8.16],[s*1.60,2.50,8.12],orange);
    m.skin([s*.48,.6,5.56],[s*3.89,.81,7.15],[s*4.05,.89,7.9],[s*.57,.69,7.51],white);
    for(let i=0;i<7;i++) {
      const angle=i*2*Math.PI/7;
      m.beam([x+.18*Math.cos(angle),-.32+.18*Math.sin(angle),3.037],
        [x+.47*Math.cos(angle+.2),-.32+.47*Math.sin(angle+.2),3.022],.036,metal);
    }
    for(let i=0;i<5;i++) m.box([s*.83,1.015,.48+i*.19],[.48,.045,.065],metal);
  }
  const hull = m.mesh();
  const label = document.createElement('canvas'); label.width=512; label.height=128;
  const ink=label.getContext('2d');
  ink.fillStyle='#153e43'; ink.textAlign='center'; ink.textBaseline='middle';
  ink.font='bold 80px sans-serif'; ink.fillText('ALIZÉ',128,67); ink.fillText('A–03',384,67);
  const positions=[], uvs=[];
  for(const [left,right,u] of [[-9.2,-4.8,0],[4.8,9.2,.5]]) {
    for(const [x,z,du,v] of [[left,.48,0,1],[left,2.38,0,0],[right,.48,.5,1],
                            [right,.48,.5,1],[left,2.38,0,0],[right,2.38,.5,0]]) {
      const y=.32+(Math.abs(x)-3.6)*.105-(z-.48)*.04;
      positions.push(x,y+.10,z); uvs.push(u+du,v);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  hull.add(new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(label),transparent:true,depthWrite:false})));
  return hull;
}

function buildCockpit() {
  const m=modelBuilder();
  m.box([0,-.82,-2.14],[2.43,.57,.60],dark);
  m.box([0,-.53,-2.18],[2.48,.06,.67],metal);
  m.box([0,-.66,-1.80],[1.37,.32,.11],teal);
  for (const s of [-1,1]) {
    m.beam([s*1.14,-.69,-1.91],[s*.94,.60,-2.25],.035,metal);
    m.beam([s*.94,.60,-2.25],[s*.91,.72,.05],.031,dark);
    m.box([s*1.16,-.74,-.85],[.18,.19,2.25],teal);
    for(let i=0;i<4;i++) m.box([s*(.75+i*.095),-.62,-1.82],[.055,.046,.054],i===0?orange:metal);
    m.box([s*.91,-.76,-1.82],[.33,.047,.045],metal);
  }
  m.beam([-.94,.60,-2.25],[.94,.60,-2.25],.035,metal);
  const cockpit = new THREE.Group();
  cockpit.add(m.mesh());
  const panel = document.createElement('canvas'); panel.width=512; panel.height=96;
  const ctx=panel.getContext('2d'), texture=new THREE.CanvasTexture(panel);
  const display=new THREE.Mesh(new THREE.PlaneGeometry(1.26,.237),new THREE.MeshBasicMaterial({map:texture}));
  display.position.set(0,-.66,-1.738); cockpit.add(display);
  function instruments(speed, clearance) {
    ctx.fillStyle='#101e23'; ctx.fillRect(0,0,512,96);
    ctx.font='18px monospace'; ctx.fillStyle='#91b6b4';
    ctx.fillText('VITESSE',14,25); ctx.fillText('HAUTEUR SOL',255,25);
    ctx.font='bold 34px monospace'; ctx.fillStyle='#c9f8df';
    ctx.fillText(Math.round(speed*3.6)+' km/h',14,73); ctx.fillText(Math.round(clearance*1000)+' m',255,73);
    texture.needsUpdate=true;
  }
  return { cockpit, instruments };
}

export function createJet(scene) {
  const root = new THREE.Group(), hull = buildAirframe();
  const { cockpit, instruments } = buildCockpit();
  root.add(hull,cockpit); root.visible=false; root.scale.setScalar(.001); scene.add(root);
  // L'origine du cockpit est l'œil du pilote, solidaire de la cellule.
  const eye = new THREE.Vector3(0,1.39,-3.25);
  cockpit.position.copy(eye);
  const light=new THREE.DirectionalLight(0xffefd7,2.05);
  light.position.set(-5,9,-4); root.add(new THREE.AmbientLight(0xe4eff7,1.38),light,light.target);
  const basis = new THREE.Matrix4(), right = new THREE.Vector3(), back = new THREE.Vector3();
  const look = new THREE.Vector3(), cameraUp = new THREE.Vector3(), ahead = new THREE.Vector3();
  const axis = new THREE.Vector3(), attitude = new THREE.Quaternion(), rotation = new THREE.Euler();
  let radius = 0, bank = 0, incline = 0;
  const jet = {
    kind:'jet', cockpit:false, stableHorizon:false, speed:0, targetKmh:330, targetHeight:150,
    clearance:0, yaw:0, pitch:0, distance:.048,
    start() {
      radius=bank=incline=0;
      this.targetKmh=330; this.targetHeight=150; this.speed=this.targetKmh/3.6;
      this.clearance=.15; this.distance=.048; this.cockpit=false; this.yaw=-.28; this.pitch=0;
      hull.visible=true; cockpit.visible=false; root.visible=true;
    },
    stop() { root.visible=false; },
    get radius() { return radius; },
    toggle() {
      this.cockpit=!this.cockpit; hull.visible=!this.cockpit; cockpit.visible=this.cockpit;
      this.yaw=this.cockpit ? 0 : -.28; this.pitch=0;
      this.refreshInstruments();
    },
    refreshInstruments() { if (this.cockpit) instruments(this.speed,this.clearance); },
    zoom(factor) { this.distance=clamp(this.distance*factor,.029,.16); },
    fly(dt, up, forward, ground, throttle, turn, climb, boost, brake) {
      this.targetKmh=clamp(this.targetKmh+throttle*95*dt,120,600);
      this.targetHeight=clamp(this.targetHeight+climb*100*dt,60,650);
      const desiredSpeed=(brake ? 120 : boost ? 900 : this.targetKmh)/3.6;
      this.speed+=(desiredSpeed-this.speed)*(1-Math.exp(-dt*(brake?1.6:.85)));
      bank+=(turn*.69-bank)*(1-Math.exp(-dt*2.8));
      forward.applyAxisAngle(up,-Math.tan(bank)*dt*27/this.speed);
      axis.crossVectors(up,forward).normalize();
      const arc=this.speed*.001/(radius || ground(up));
      up.applyAxisAngle(axis,arc*dt).normalize();
      forward.applyAxisAngle(axis,arc*dt).normalize();
      const floor=ground(up), clearance=this.targetHeight*.001;
      // Échantillons du relief déjà disponible en avant du nez. Pas de demande réseau supplémentaire.
      const near=ground(ahead.copy(up).applyAxisAngle(axis,arc*.9));
      const far=ground(ahead.copy(up).applyAxisAngle(axis,arc*2.4));
      const target=Math.max(floor,near-.014,far-.055)+clearance;
      const previous=radius || floor+clearance;
      radius=previous+(target-previous)*(1-Math.exp(-dt*(target>previous ? 2.8 : 1.15)));
      radius=Math.max(radius,floor+.045);
      this.clearance=radius-floor;
      const slope=Math.atan2(radius-previous,Math.max(.000001,this.speed*.001*dt));
      incline+=(clamp(slope,-.31,.38)-incline)*(1-Math.exp(-dt*2.2));
    },
    pose(up,forward,ground,pos,quat,moving=false) {
      if (!moving || !radius) { radius=ground(up)+this.targetHeight*.001; this.clearance=this.targetHeight*.001; }
      right.crossVectors(forward,up).normalize(); back.copy(forward).negate();
      root.position.copy(up).multiplyScalar(radius);
      root.quaternion.setFromRotationMatrix(basis.makeBasis(right,up,back));
      attitude.setFromEuler(rotation.set(incline,0,-bank,'XZY')); root.quaternion.multiply(attitude);
      if (this.cockpit) {
        pos.copy(eye).multiplyScalar(.001).applyQuaternion(root.quaternion).add(root.position);
        cameraUp.set(0,1,0).applyQuaternion(root.quaternion);
        if (this.stableHorizon) cameraUp.copy(up);
        look.set(0,0,-1).applyQuaternion(root.quaternion).applyAxisAngle(cameraUp,this.yaw);
        right.crossVectors(look,cameraUp).normalize();
        look.applyAxisAngle(right,this.pitch-.10).add(pos);
      } else {
        const elevation=.32+this.pitch;
        look.copy(forward).applyAxisAngle(up,this.yaw);
        pos.copy(root.position).addScaledVector(look,-this.distance*Math.cos(elevation))
          .addScaledVector(up,this.distance*Math.sin(elevation));
        pos.setLength(Math.max(pos.length(),ground(pos)+.004));
        look.copy(root.position).addScaledVector(forward,.004); cameraUp.copy(up);
      }
      quat.setFromRotationMatrix(basis.lookAt(pos,look,cameraUp));
    }
  };
  return jet;
}
