// Alizé, avion d'exploration fictif. La maquette est en mètres, la planète en kilomètres.
import * as THREE from './three.module.min.js';
import { createExhaust } from './jet-exhaust.js';

const clamp = THREE.MathUtils.clamp;
const cruiseKmh = 330, maxKmh = 600, cruiseHeight = 100;
const white = 0xd9d3c4, red = 0xa82d26, metal = 0x69625b, dark = 0x2a292c;
const nozzle = new THREE.Vector3(0,1.39,5.62);

function stickAxis(pixels, halfSize) {
  // Le cercle central laisse le pilote relâcher le virage ou garder sa hauteur.
  return Math.sign(pixels) * clamp((Math.abs(pixels)-12)/Math.max(1,halfSize*.78-12),0,1);
}
export function readJetMouse(event, rect, stick) {
  return stick.set(stickAxis(event.clientX-rect.left-rect.width/2,rect.width/2),
    stickAxis(rect.top+rect.height/2-event.clientY,rect.height/2));
}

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
  function triangle(a, b, c, paint) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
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
  function mesh(options = {}, luminous = false) {
    const geo = new THREE.BufferGeometry();
    for (const [name, values] of [['position', pos], ['normal', normals], ['color', colors]])
      geo.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
    if (options.map) {
      const uv = [];
      for (let i=0; i<pos.length; i+=3) {
        const x=Math.abs(normals[i]), y=Math.abs(normals[i+1]), z=Math.abs(normals[i+2]);
        uv.push(pos[i+(x>y && x>z ? 1 : 0)]/3.2, pos[i+(z>x && z>y ? 1 : 2)]/3.2);
      }
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    }
    const Material = luminous ? THREE.MeshBasicMaterial : THREE.MeshPhongMaterial;
    return new THREE.Mesh(geo, new Material({vertexColors:true, side:THREE.DoubleSide, ...options}));
  }
  return { add, skin, triangle, box, beam, mesh };
}

// Les joints et les rivets se répètent sur les tôles, à l'échelle de la maquette.
function panelTexture() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 256;
  const c = tile.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 256, 256);
  for (const [x, y, w, h, shade] of [[0,0,156,98,244], [156,0,100,98,233], [0,98,78,158,237], [78,98,178,158,249]]) {
    c.fillStyle = 'rgb(' + [shade,shade,shade].join(',') + ')';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#a29e96';
    c.lineWidth = 1.4;
    c.strokeRect(x, y, w, h);
    c.fillStyle = '#928e88';
    for (let i = 7; i < w; i += 23) {
      c.fillRect(x+i, y+4, 1.7, 1.7);
      c.fillRect(x+i, y+h-5, 1.7, 1.7);
    }
  }
  const map = new THREE.CanvasTexture(tile);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

function buildAirframe() {
  const m = modelBuilder(), lamps = modelBuilder();
  // Le nez pointe vers -Z. Chaque couple décrit la largeur, le ventre et le dos.
  const stations = [[-9.2,.22,-.08,.06],[-8.75,.48,-.24,.13],[-6.3,1.22,-.54,.55],
    [-3.35,1.85,-.83,1.04],[-.7,2.38,-.99,1.16],[2.5,2.52,-.89,1.24],[5.35,1.94,-.71,1.01],[6.9,1.26,-.33,.64]];
  function ring([z,w,b,t]) {
    return [[-w*.56,t,z],[w*.56,t,z],[w,.19,z],[w*.90,b*.68,z],[w*.56,b,z],
      [-w*.56,b,z],[-w*.90,b*.68,z],[-w,.19,z]];
  }
  for (let i = 1; i < stations.length; i++) {
    const a = ring(stations[i-1]), b = ring(stations[i]);
    for (let j = 0; j < a.length; j++) {
      const k = (j+1) % a.length;
      m.skin(a[j], b[j], b[k], a[k], i === 1 ? metal : [white,white,0xc3bcae,metal,dark,metal,0xc3bcae,white][j]);
    }
  }
  for (const i of [0, stations.length-1]) {
    const edge = ring(stations[i]);
    for (let j=1; j<edge.length-1; j++) m.triangle(edge[0],edge[j],edge[j+1],dark);
  }

  // Verrière en fuseau. Les arceaux suivent exactement la courbure du verre.
  const canopy = [[-7.25,.23,.40,.48],[-6.1,.72,.59,1.03],[-4.7,1.04,.80,1.66],
    [-3.1,1.13,1.01,2.02],[-1.95,1.03,1.08,1.95],[-1.08,.76,1.13,1.56],[-.74,.51,1.15,1.20]];
  function windowPoint([z,w,b,t], j) {
    const a = Math.PI*j/12;
    return [w*Math.cos(a), b+(t-b)*Math.sin(a), z];
  }
  const glazing=new THREE.BufferGeometry(), glassPoints=[], glassFaces=[];
  for (const section of canopy) {
    for (let j=0; j<=12; j++) glassPoints.push(...windowPoint(section,j));
  }
  for (let i=1; i<canopy.length; i++) {
    for (let j=0; j<12; j++) {
      const a=windowPoint(canopy[i-1],j), b=windowPoint(canopy[i],j);
      const c=windowPoint(canopy[i],j+1), d=windowPoint(canopy[i-1],j+1);
      const k=(i-1)*13+j;
      glassFaces.push(k,k+1,k+14,k,k+14,k+13);
      if (j === 0 || j === 11) m.beam(j ? d : a, j ? c : b, .067, metal);
      if (i === 4 || i === 6) m.beam(b,c,i === 6 ? .060 : .028,metal);
    }
  }
  glazing.setAttribute('position',new THREE.Float32BufferAttribute(glassPoints,3));
  glazing.setIndex(glassFaces); glazing.computeVertexNormals();
  // Siège, appuie-tête et casque visibles à travers le verre ambré.
  m.box([0,1.14,-3.22],[.72,.92,.28],dark,[-.17,0,0]);
  m.box([0,1.60,-3.25],[.47,.28,.23],metal);
  m.add(new THREE.SphereGeometry(.24,16,12),0xb5a490,[0,1.51,-3.64]);
  m.box([0,1.51,-3.82],[.36,.13,.09],dark);
  m.box([0,.89,-5.27],[1.14,.24,.43],dark,[.19,0,0]);

  // Ailes basses en flèche. Les bandes épousent le profil des deux faces.
  const wingRoot=1.18, wingTip=9.9;
  function wingPoint(sign, span, chord, bottom=false) {
    const t=(span-wingRoot)/(wingTip-wingRoot);
    const lead=-4.15+7.25*t, tail=6.55-1.6*t;
    const thickness=(1-.84*t)*Math.sin(Math.PI*chord)**.72;
    return [sign*span, .04+.22*t+thickness*(bottom ? -.42 : .52), lead+(tail-lead)*chord];
  }
  for (const s of [-1,1]) {
    const spans=[wingRoot,3.8,5.9,6.38,6.6,7.15,8.52,9.42,wingTip], chords=[0,.07,.29,.7,.81,.97,1];
    for (let i=1; i<spans.length; i++) {
      for (let j=1; j<chords.length; j++) {
        const color = j === 6 ? metal : i === 3 || i === 5 || i === 8 ? red : white;
        for (const bottom of [false,true]) {
          const point=(span,chord)=>wingPoint(s,span,chord,bottom);
          m.skin(point(spans[i-1],chords[j-1]),point(spans[i],chords[j-1]),
            point(spans[i],chords[j]),point(spans[i-1],chords[j]),bottom ? 0x9b9589 : color);
        }
      }
    }
    const tip = (chord,height) => {const p=wingPoint(s,wingTip,chord); p[1]+=height; return p;};
    m.triangle(tip(.02,0),tip(.85,.55),tip(1,0),red);
    lamps.beam(tip(.22,.015),tip(.62,.015),.042,0xff4029);

    // Les prises latérales s'ouvrent vers l'avant dans l'épaisseur des épaules.
    const inlet=[[s*1.25,1.03,-3.3],[s*3.47,.56,-2.36],[s*2.88,-.43,-1.96],[s*1.65,-.42,-2.8]];
    const duct=inlet.map(([x,y,z])=>[x*.99,y+.13,z+2.55]);
    const inner=inlet.map(([x,y,z])=>[s*2.32+(x-s*2.32)*.84,.16+(y-.16)*.76,z+.12]);
    for (let j=0; j<4; j++) {
      const k=(j+1)%4;
      m.skin(inlet[j],inlet[k],duct[k],duct[j],j<2 ? white : metal);
      m.skin(inlet[j],inner[j],inner[k],inlet[k],metal);
    }
    m.skin(...inner,0x1c1919);
    // Chaque dérive porte un chevron crème sur une bande rouge.
    const fin=(height,chord,offset=0)=>[s*(1.97+.60*height+offset),.88+3.68*height,
      1.15+2.05*height+chord*(4.42-2.51*height)];
    for (const [a,b,color] of [[0,.23,white],[.23,.74,red],[.74,.92,white],[.92,1,metal]]) {
      for (const depth of [-.08,.08]) m.skin(fin(a,0,depth),fin(b,0,depth),fin(b,1,depth),fin(a,1,depth),color);
      m.skin(fin(a,0,-.08),fin(b,0,-.08),fin(b,0,.08),fin(a,0,.08),metal);
      m.skin(fin(a,1,-.08),fin(b,1,-.08),fin(b,1,.08),fin(a,1,.08),dark);
    }
    m.skin(fin(1,0,-.08),fin(1,1,-.08),fin(1,1,.08),fin(1,0,.08),metal);
    for (const depth of [-.085,.085]) {
      const stripe=(a,b,c,d)=>m.skin(fin(...a,depth),fin(...b,depth),fin(...c,depth),fin(...d,depth),white);
      stripe([.34,.26],[.65,.42],[.65,.51],[.34,.37]);
      stripe([.65,.42],[.65,.51],[.34,.68],[.34,.58]);
    }
    for (let j=0; j<5; j++) m.box([s*1.39,1.18,.28+j*.27],[.63,.09,.13],dark);
    // Grilles de poupe et feux encastrés sous les dérives.
    m.box([s*.62,.21,6.91],[.93,.44,.06],metal);
    for (let j=0; j<4; j++) m.box([s*.62,.07+j*.092,6.948],[.85,.048,.03],dark);
    lamps.box([s*.96,.49,6.942],[.29,.047,.03],0xff673a);
  }

  // Turbine dorsale unique, ailettes sombres et anneau lumineux aux deux extrémités.
  const engineY=nozzle.y;
  function cylinder(front,back,rFront,rBack,color) {
    m.add(new THREE.CylinderGeometry(rBack,rFront,back-front,36,1,true),color,
      [0,engineY,(front+back)/2],[Math.PI/2,0,0]);
  }
  cylinder(-.83,-.65,1.10,1.23,metal);
  cylinder(-.65,.3,1.23,1.27,red);
  cylinder(.3,.44,1.28,1.28,dark);
  cylinder(.44,2.35,1.26,1.35,red);
  cylinder(2.35,2.5,1.36,1.36,metal);
  cylinder(2.5,4.35,1.35,1.16,red);
  cylinder(4.35,nozzle.z,1.16,.94,metal);
  for (let i=0; i<11; i++) {
    const a=i*Math.PI/10, x=Math.cos(a), y=Math.sin(a);
    m.beam([1.27*x,engineY+1.27*y,.58],[1.34*x,engineY+1.34*y,2.18],.021,metal);
    m.beam([1.12*x,engineY+1.12*y,4.59],[.98*x,engineY+.98*y,5.47],.044,dark);
  }
  for (const [z,r,face] of [[-.83,1.1,-1],[nozzle.z,.94,1]]) {
    const p=(angle,radius,depth)=>[Math.cos(angle)*radius,engineY+Math.sin(angle)*radius,z+face*depth];
    for (let i=0; i<36; i++) {
      const a=i*Math.PI/18,b=(i+1)*Math.PI/18;
      m.skin(p(a,r,0),p(b,r,0),p(b,r*.87,-.08),p(a,r*.87,-.08),dark);
      lamps.skin(p(a,r*.87,-.08),p(b,r*.87,-.08),p(b,r*.59,-.15),p(a,r*.59,-.15),i%3 ? 0xff6134 : 0x8a2822);
      m.skin(p(a,r*.59,-.15),p(b,r*.59,-.15),p(b+.32,r*.24,-.05),p(a+.32,r*.24,-.05),i%2 ? dark : metal);
      m.triangle(p(a+.32,r*.24,-.05),p(b+.32,r*.24,-.05),p(0,0,.08),metal);
    }
  }

  const hull = m.mesh({map:panelTexture()});
  const glassMaterial=new THREE.MeshPhongMaterial({color:0x826954,specular:0x827b76,
    shininess:46,transparent:true,opacity:.67,side:THREE.FrontSide,depthWrite:false});
  hull.add(new THREE.Mesh(glazing,glassMaterial), lamps.mesh({}, true));
  // Marquage sur l'extrados. Les quatre coins suivent la pente de l'aile.
  const label=document.createElement('canvas'); label.width=512; label.height=192;
  const ink=label.getContext('2d');
  ink.fillStyle='#322e2c'; ink.textAlign='center';
  ink.font='bold 95px sans-serif'; ink.fillText('A-27',256,100);
  ink.font='bold 43px sans-serif'; ink.fillText('R E C O N',256,153);
  const mark=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(label),transparent:true,
    depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
  for (const s of [-1,1]) {
    const corners=[[4.1,.33],[5.78,.33],[5.78,.53],[4.1,.53]].map(([x,t])=>wingPoint(s,x,t));
    const geo=new THREE.BufferGeometry().setFromPoints(corners.map(([x,y,z])=>new THREE.Vector3(x,y+.025,z)));
    geo.setIndex([0,1,2,0,2,3]);
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(s===1 ? [0,1,1,1,1,0,0,0] : [1,1,0,1,0,0,1,0],2));
    hull.add(new THREE.Mesh(geo,mark));
  }
  return hull;
}

function buildCockpit() {
  const m=modelBuilder();
  m.box([0,-.82,-2.14],[2.43,.57,.60],dark);
  m.box([0,-.53,-2.18],[2.48,.06,.67],metal);
  m.box([0,-.66,-1.80],[1.37,.32,.11],dark);
  for (const s of [-1,1]) {
    m.beam([s*1.14,-.69,-1.91],[s*.94,.60,-2.25],.035,metal);
    m.beam([s*.94,.60,-2.25],[s*.91,.72,.05],.031,dark);
    m.box([s*1.16,-.74,-.85],[.18,.19,2.25],dark);
    for(let i=0;i<4;i++) m.box([s*(.75+i*.095),-.62,-1.82],[.055,.046,.054],i===0?red:metal);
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
  const exhaust = createExhaust(hull,scene,nozzle);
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
  let radius = 0, bank = 0, incline = 0, thrust = 0;
  const jet = {
    kind:'jet', cockpit:false, stableHorizon:false, speed:0, targetKmh:cruiseKmh, targetHeight:cruiseHeight,
    clearance:0, yaw:0, pitch:0, distance:.036,
    start() {
      radius=bank=incline=0;
      exhaust.reset(); thrust=(cruiseKmh-120)/(maxKmh-120);
      this.targetKmh=cruiseKmh; this.targetHeight=cruiseHeight; this.speed=this.targetKmh/3.6;
      this.clearance=cruiseHeight*.001; this.distance=.036; this.cockpit=false; this.yaw=this.pitch=0;
      this.centerView=true;
      hull.visible=true; cockpit.visible=false; root.visible=true;
    },
    stop() { root.visible=false; exhaust.reset(); },
    get radius() { return radius; },
    toggle() {
      this.cockpit=!this.cockpit; hull.visible=!this.cockpit; cockpit.visible=this.cockpit;
      this.yaw=this.pitch=0;
      this.refreshInstruments();
    },
    refreshInstruments() { if (this.cockpit) instruments(this.speed,this.clearance); },
    setSpeed(kmh) { this.targetKmh=clamp(kmh,120,maxKmh); },
    zoom(factor) { this.distance=clamp(this.distance*factor,.029,.16); },
    fly(dt, up, forward, ground, throttle, turn, climb, boost, brake) {
      if (this.centerView) {
        this.yaw=Math.atan2(Math.sin(this.yaw),Math.cos(this.yaw))*Math.exp(-dt*5);
        this.pitch*=Math.exp(-dt*5);
      }
      this.setSpeed(this.targetKmh+throttle*95*dt);
      this.targetHeight=clamp(this.targetHeight+climb*100*dt,60,650);
      const desiredSpeed=(brake ? 120 : boost ? maxKmh : this.targetKmh)/3.6;
      const demand=clamp((desiredSpeed*3.6-120)/(maxKmh-120)+(desiredSpeed-this.speed)/55,0,1);
      thrust+=(demand-thrust)*(1-Math.exp(-dt*5));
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
      radius=Math.max(radius,floor+Math.min(this.clearance,clearance));
      this.clearance=radius-floor;
      const slope=Math.atan2(radius-previous,Math.max(.000001,this.speed*.001*dt));
      incline+=(clamp(slope,-.31,.38)-incline)*(1-Math.exp(-dt*2.2));
    },
    pose(up,forward,ground,pos,quat,moving=false,dt=0) {
      if (!moving || !radius) { radius=ground(up)+this.targetHeight*.001; this.clearance=this.targetHeight*.001; }
      right.crossVectors(forward,up).normalize(); back.copy(forward).negate();
      root.position.copy(up).multiplyScalar(radius);
      root.quaternion.setFromRotationMatrix(basis.makeBasis(right,up,back));
      attitude.setFromEuler(rotation.set(incline,0,-bank,'XZY')); root.quaternion.multiply(attitude);
      if (moving) exhaust.update(dt,root,up,thrust);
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
        const lead=.007*Math.max(0,Math.cos(this.yaw))**2;
        look.copy(root.position).addScaledVector(forward,lead).addScaledVector(up,.004); cameraUp.copy(up);
      }
      quat.setFromRotationMatrix(basis.lookAt(pos,look,cameraUp));
    }
  };
  return jet;
}
