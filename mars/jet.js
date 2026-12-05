// Alizé, avion d'exploration fictif. La maquette est en mètres, la planète en kilomètres.
import * as THREE from './three.module.min.js';
import { createExhaust } from './jet-exhaust.js?v=2';
import { createAirflow } from './jet-airflow.js';

const clamp = THREE.MathUtils.clamp;
const cruiseKmh = 330, maxKmh = 2400, minClearance = .100; // kilomètres au-dessus du relief
const white = 0xd9d3c4, red = 0xa82d26, metal = 0x69625b, dark = 0x2a292c;
const nozzle = new THREE.Vector3(0,1.39,5.62);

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
  const normal = new THREE.Vector3(), edge = new THREE.Vector3();
  function triangle(a, b, c, paint) {
    normal.set(b[0]-a[0], b[1]-a[1], b[2]-a[2]);
    edge.set(c[0]-a[0], c[1]-a[1], c[2]-a[2]);
    normal.cross(edge).normalize();
    color.setHex(paint).convertLinearToSRGB();
    pos.push(...a, ...b, ...c);
    for (let i=0; i<3; i++) {
      normals.push(normal.x, normal.y, normal.z);
      colors.push(color.r, color.g, color.b);
    }
  }
  function skin(a, b, c, d, paint) {
    triangle(a,b,c,paint);
    triangle(a,c,d,paint);
  }
  function box(at, size, paint, rotation) {
    add(new THREE.BoxGeometry(...size), paint, at, rotation);
  }
  function beam(a, b, radius, paint) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const dir = end.clone().sub(start);
    const geo = new THREE.CylinderGeometry(radius, radius, dir.length(), 6, 1, true);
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
    c.strokeStyle = '#928a7e';
    c.lineWidth = 1.7;
    c.strokeRect(x, y, w, h);
    c.fillStyle = '#fff';
    c.fillRect(x+2, y+2, w-4, 1);
    c.fillStyle = '#877f74';
    for (let i = 8; i < w-4; i += 23) {
      c.fillRect(x+i, y+4, 2, 2);
      c.fillRect(x+i, y+h-6, 2, 2);
    }
    for (let i = 12; i < h-4; i += 25) {
      c.fillRect(x+4, y+i, 2, 2);
      c.fillRect(x+w-6, y+i, 2, 2);
    }
  }
  // Éclats de peinture au bord des plaques et traces dans le sens du vol.
  for (let i=0; i<75; i++) {
    const x=(i*83+11)%256, y=(i*47+3)%256;
    c.fillStyle = i%3 ? 'rgba(95,73,55,.10)' : 'rgba(80,63,51,.23)';
    c.fillRect(x,y,1+i%3,2+i%8);
  }
  const map = new THREE.CanvasTexture(tile);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

// Une seule texture et un seul maillage pour les deux écussons et les matricules.
function insignia() {
  const sheet=document.createElement('canvas');
  sheet.width=1024; sheet.height=512;
  const ink=sheet.getContext('2d');
  ink.translate(256,256);
  ink.fillStyle='#a3392c';
  ink.beginPath(); ink.ellipse(0,-18,129,114,0,Math.PI,2*Math.PI); ink.fill();
  ink.fillStyle='#514940';
  ink.beginPath(); ink.moveTo(-137,60); ink.lineTo(-38,-51); ink.lineTo(-11,-22);
  ink.lineTo(22,-71); ink.lineTo(140,61); ink.lineTo(47,11); ink.lineTo(24,-22);
  ink.lineTo(-15,46); ink.lineTo(-40,11); ink.closePath(); ink.fill();
  for (const sign of [-1,1]) {
    ink.save(); ink.scale(sign,1);
    ink.strokeStyle=ink.fillStyle='#514940'; ink.lineWidth=6;
    ink.beginPath(); ink.moveTo(12,155); ink.bezierCurveTo(127,149,206,51,172,-88); ink.stroke();
    for (let i=0; i<9; i++) {
      const a=-.42+i*.205, x=171*Math.cos(a), y=148*Math.sin(a);
      for (const side of [-1,1]) {
        ink.save(); ink.translate(x,y); ink.rotate(a-.40+side*.61);
        ink.beginPath(); ink.moveTo(0,0); ink.quadraticCurveTo(-9,-17,0,-36);
        ink.quadraticCurveTo(11,-16,0,0); ink.fill(); ink.restore();
      }
    }
    ink.restore();
  }
  ink.setTransform(1,0,0,1,0,0);
  ink.fillStyle='#292622'; ink.textAlign='center';
  ink.font='900 160px sans-serif'; ink.fillText('A-27',768,186,472);
  ink.font='bold 67px sans-serif'; ink.fillText('R E C O N',768,267,385);
  const positions=[], uvs=[];
  function quad(corners, u0,v0,u1,v1) {
    const uv=[[u0,v1],[u1,v1],[u1,v0],[u0,v0]];
    for (const i of [0,1,2,0,2,3]) {
      positions.push(...corners[i]); uvs.push(...uv[i]);
    }
  }
  function mesh() {
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    geometry.computeVertexNormals();
    const material=new THREE.MeshPhongMaterial({map:new THREE.CanvasTexture(sheet),side:THREE.DoubleSide,
      alphaTest:.23,shininess:3,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    return new THREE.Mesh(geometry,material);
  }
  return {quad,mesh};
}

function buildAirframe() {
  const m = modelBuilder(), lamps = modelBuilder(), markings=insignia();
  // Le nez pointe vers -Z. Chaque couple décrit la largeur, le ventre et le dos.
  const stations = [[-9.2,.22,-.08,.06],[-8.75,.48,-.24,.13],[-6.3,1.22,-.54,.55],
    [-3.35,1.85,-.83,1.04],[-.7,2.38,-.99,1.16],[2.5,2.52,-.89,1.24],[5.35,1.94,-.71,1.01],[6.9,1.26,-.33,.64]];
  function flank(s,[z,w,b,t],h,offset=0) {
    return [s*(w*(.91+.09*h)+offset),b*.70*(1-h)+t*.68*h,z];
  }
  function ring(section) {
    const [z,w,b,t]=section;
    return [[-w*.56,t,z],[w*.56,t,z],flank(1,section,1),flank(1,section,0),[w*.56,b,z],
      [-w*.56,b,z],flank(-1,section,0),flank(-1,section,1)];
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
  // Bande mate devant le pare-brise.
  m.skin([-.12,.15,-8.70],[.12,.15,-8.70],[.34,.42,-7.22],[-.34,.42,-7.22],0x655e57);

  // Verrière en fuseau. Les arceaux suivent exactement la courbure du verre.
  const canopy = [[-7.25,.23,.42,.49],[-6.1,.72,.62,1.17],[-4.7,1.04,.85,1.86],
    [-3.1,1.13,1.09,2.25],[-1.95,1.03,1.15,2.15],[-1.08,.76,1.19,1.70],[-.74,.51,1.20,1.28]];
  function windowPoint([z,w,b,t], j) {
    const a = Math.PI*j/12;
    return [w*Math.cos(a), b+(t-b)*Math.sin(a), z];
  }
  const glazing=new THREE.BufferGeometry(), glassPoints=[], glassFaces=[];
  for (const section of canopy) {
    for (let j=0; j<=12; j++) {
      glassPoints.push(...windowPoint(section,j));
    }
  }
  for (let i=1; i<canopy.length; i++) {
    const fore=canopy[i-1], aft=canopy[i];
    const rim=fore.map((v,k)=>v+(aft[k]-v)*(i===6 ? .05 : .92));
    const outside=section=>[section[0],section[1]+.014,section[2]+.012,section[3]+.025];
    const frameFore=outside(rim), frameAft=outside(aft);
    m.skin([-fore[1],fore[2],fore[0]],[fore[1],fore[2],fore[0]],
      [aft[1],aft[2],aft[0]],[-aft[1],aft[2],aft[0]],0x262425);
    for (let j=0; j<12; j++) {
      const a=windowPoint(canopy[i-1],j), b=windowPoint(canopy[i],j);
      const c=windowPoint(canopy[i],j+1), d=windowPoint(canopy[i-1],j+1);
      const k=(i-1)*13+j;
      glassFaces.push(k,k+1,k+14,k,k+14,k+13);
      if (j === 0 || j === 11) m.beam(j ? d : a, j ? c : b, .076,0x514b47);
      if (i === 2 || i === 5 || i === 6) {
        m.skin(windowPoint(frameFore,j),windowPoint(frameAft,j),windowPoint(frameAft,j+1),
          windowPoint(frameFore,j+1),i===6 ? 0xbeb4a3 : metal);
      }
    }
  }
  glazing.setAttribute('position',new THREE.Float32BufferAttribute(glassPoints,3));
  glazing.setIndex(glassFaces); glazing.computeVertexNormals();
  // Siège, appuie-tête et casque visibles à travers le verre ambré.
  m.box([0,1.47,-3.04],[.88,.97,.27],0x383435,[-.18,0,0]);
  m.box([0,1.93,-3.02],[.54,.30,.27],0x7f4739);
  const suit=new THREE.SphereGeometry(1,12,8).scale(.35,.38,.23);
  m.add(suit,0x88564a,[0,1.43,-3.50],[-.16,0,0]);
  m.add(new THREE.SphereGeometry(.255,12,8),0xd6c6a9,[0,1.82,-3.54]);
  m.add(new THREE.SphereGeometry(.26,12,5,Math.PI*.15,Math.PI*.7,1.04,.92),dark,[0,1.82,-3.54],[0,Math.PI,0]);
  m.box([0,1.06,-5.16],[1.17,.30,.44],dark,[.23,0,0]);
  for (const s of [-1,1]) {
    m.skin([s*.24,1.68,-3.61],[s*.16,1.68,-3.67],[s*.08,1.28,-3.74],[s*.17,1.28,-3.73],0xc0a074);
    const elbow=[s*.36,1.25,-3.73];
    m.beam([s*.28,1.61,-3.49],elbow,.092,0x84554b);
    m.beam(elbow,[s*.25,1.32,-3.99],.072,0x69554c);
    m.beam([s*.44,1.15,-3.26],[s*.44,1.69,-3.10],.056,metal);
  }

  // Ailes basses en flèche. Les bandes épousent le profil des deux faces.
  const wingRoot=1.18, wingTip=9.9;
  function leadingEdge(span) {
    return span<3.8 ? -1.32+(span-wingRoot)*.20 : -.796+(span-3.8)*.64;
  }
  function wingPoint(sign, span, chord, bottom=false) {
    const t=(span-wingRoot)/(wingTip-wingRoot);
    const lead=leadingEdge(span), tail=6.55-1.6*t;
    const thickness=(1-.84*t)*Math.sin(Math.PI*chord)**.72;
    return [sign*span, .04+.22*t+thickness*(bottom ? -.42 : .52), lead+(tail-lead)*chord];
  }
  for (const s of [-1,1]) {
    const spans=[wingRoot,3.8,5.9,6.38,6.6,7.15,8.52,9.42,wingTip], chords=[0,.07,.29,.7,.81,.97,1];
    for (let i=1; i<spans.length; i++) {
      for (let j=1; j<chords.length; j++) {
        if (j>=5 && i>=2 && i<=7) continue;  // Découpe des gouvernes.
        const color = j === 6 ? metal : i === 3 || i === 5 || i === 8 ? red : j===1 ? 0xb9b0a2 : white;
        for (const bottom of [false,true]) {
          const point=(index,chord)=>{
            const sweep=index>=2 && index<=5 ? .80*(1-chord) : 0;
            return wingPoint(s,spans[index]+sweep,chord,bottom);
          };
          m.skin(point(i-1,chords[j-1]),point(i,chords[j-1]),
            point(i,chords[j]),point(i-1,chords[j]),bottom ? 0x9b9589 : color);
        }
      }
    }
    const tip = (chord,height) => {const p=wingPoint(s,wingTip,chord); p[1]+=height; return p;};
    m.triangle(tip(.02,0),tip(.85,.55),tip(1,0),red);
    lamps.beam(tip(.22,.015),tip(.62,.015),.042,0xff4029);

    for (const [inner,outer,paint] of [[3.84,6.59,0xbfb8ab],[6.68,9.38,0xcac3b6]]) {
      const flap=(x,chord,bottom=false)=>{
        const p=wingPoint(s,x,chord,bottom);
        p[1]-=(chord-.81)*.44;
        return p;
      };
      for (const bottom of [false,true]) {
        m.skin(flap(inner,.827,bottom),flap(outer,.827,bottom),flap(outer,1,bottom),flap(inner,1,bottom),bottom ? metal : paint);
      }
      m.skin(flap(inner,.827),flap(outer,.827),flap(outer,.827,true),flap(inner,.827,true),dark);
      for (const x of [inner,outer]) {
        m.triangle(flap(x,.827),flap(x,.827,true),flap(x,1),metal);
        const hinge=wingPoint(s,x+(x===inner ? .21 : -.21),.808);
        m.box(hinge,[.105,.10,.46],metal,[.13,0,0]);
      }
    }

    // L'écusson garde sa forme sur l'aile en flèche.
    const crest=(u,v)=>{
      const x=3.64+2.55*v, lead=leadingEdge(x), tail=wingPoint(s,x,1)[2];
      const p=wingPoint(s,x,(1.02+2.55*u-lead)/(tail-lead));
      p[1]+=.024;
      return p;
    };
    for (let i=0; i<3; i++) {
      const v=i/3, end=(i+1)/3;
      markings.quad([crest(0,v),crest(1,v),crest(1,end),crest(0,end)],0,1-end,.5,1-v);
    }
    const onWing=(x,chord,lift)=>{
      const p=wingPoint(s,x,chord); p[1]+=lift; return p;
    };
    m.skin(onWing(3.55,.61,.038),onWing(4.44,.61,.038),onWing(4.44,.75,.038),onWing(3.55,.75,.038),dark);
    for (let i=0; i<4; i++) {
      const t=.615+i*.033;
      m.skin(onWing(3.58,t,.065),onWing(4.41,t,.065),onWing(4.41,t+.018,.035),onWing(3.58,t+.018,.035),metal);
    }

    function side(z,h) {
      const i=stations.findIndex(section=>section[0]>=z);
      const a=stations[i-1], b=stations[i], t=(z-a[0])/(b[0]-a[0]);
      return flank(s,a.map((value,j)=>value+(b[j]-value)*t),h,.017);
    }
    const serialFront=-6.93, serialBack=-5.15;
    const serialU=z=>.5+.5*(s<0 ? z-serialFront : serialBack-z)/(serialBack-serialFront);
    for (const [a,b] of [[serialFront,-6.3],[-6.3,serialBack]]) {
      markings.quad([side(a,.96),side(b,.96),side(b,.11),side(a,.11)],serialU(a),.44,serialU(b),.99);
    }
    for (let i=0; i<3; i++) {
      const z=-5.0+i*.17;
      m.skin(side(z,.12),side(z+.105,.12),side(z+.32,.83),side(z+.215,.83),red);
    }
    m.skin(side(-4.37,.11),side(-4.18,.11),side(-3.88,.84),side(-4.02,.92),dark);
    m.skin(side(-4.02,.92),side(-3.88,.84),side(-3.53,.14),side(-3.74,.14),dark);
    const sillA=side(-5.4,.02), sillB=side(-4.55,.02);
    m.beam(sillA,sillB,.066,dark);
    for (let i=0; i<3; i++) lamps.beam(side(-5.35+i*.26,.025),side(-5.16+i*.26,.025),.067,0xffb75c);

    // Les prises latérales s'ouvrent vers l'avant dans l'épaisseur des épaules.
    const inlet=[[s*1.72,1.10,-3.55],[s*3.78,.93,-2.36],[s*2.94,-.44,-1.96],[s*2.10,-.38,-3.12]];
    const duct=[[s*1.52,1.21,.68],[s*3.59,.70,.90],[s*3.05,-.27,.98],[s*1.87,-.35,.72]];
    const inner=inlet.map(([x,y,z])=>[s*2.59+(x-s*2.59)*.91,.24+(y-.24)*.83,z+.075]);
    const throat=inner.map(([x,y,z])=>[s*2.70+(x-s*2.70)*.78,.22+(y-.22)*.73,z+.65]);
    for (let j=0; j<4; j++) {
      const k=(j+1)%4;
      m.skin(inlet[j],inlet[k],duct[k],duct[j],j<2 ? white : metal);
      m.skin(inlet[j],inner[j],inner[k],inlet[k],j===0 ? 0xb3a99a : metal);
      m.skin(inner[j],inner[k],throat[k],throat[j],[0x29272b,0x393535,0x483e38,0x252326][j]);
    }
    m.skin(...throat,0x151619);
    const vane=(a,b)=>a.map((value,j)=>value+(b[j]-value)*.55+(j===2 ? .29 : 0));
    const top=vane(inner[0],inner[1]), foot=vane(inner[3],inner[2]);
    m.skin(top,foot,[foot[0],foot[1],foot[2]+.32],[top[0],top[1],top[2]+.32],0x655b53);
    // Trappe emboutie sur l'épaule. Son bord accroche la lumière de profil.
    const shoulder=(u,v,lift)=>inlet[0].map((p,j)=>(1-v)*(p*(1-u)+inlet[1][j]*u)
      +v*(duct[0][j]*(1-u)+duct[1][j]*u)+(j===1 ? lift : 0));
    const cover=[[.15,.12],[.78,.12],[.88,.21],[.84,.70],[.71,.78],[.16,.71]];
    const rim=cover.map(([u,v])=>shoulder(u,v,.025));
    const lid=cover.map(([u,v])=>shoulder(.5+(u-.5)*.95,.45+(v-.45)*.94,.081));
    for (let i=0; i<lid.length; i++) {
      const k=(i+1)%lid.length;
      m.skin(rim[i],rim[k],lid[k],lid[i],metal);
      m.triangle(lid[i],lid[k],shoulder(.47,.43,.09),0xcac1b1);
    }
    for (const u of [.25,.72]) {
      m.skin(shoulder(u,.55,.093),shoulder(u+.075,.55,.093),
        shoulder(u+.075,.60,.093),shoulder(u,.60,.093),0x6b6157);
    }
    m.skin(duct[0],duct[1],[s*3.43,.47,1.48],[s*1.48,1.20,1.46],0xb4a999);
    // Raccord de dérive, de la prise d'air jusqu'à la poupe.
    const fairing=[
      [-.03,[1.50,1.19],[1.68,1.27],[1.87,1.26],[2.28,.93]],
      [1.45,[1.44,1.20],[1.72,1.49],[2.18,1.45],[2.90,.57]],
      [4.74,[1.40,1.12],[1.71,1.33],[2.22,1.28],[2.90,.40]],
      [6.26,[1.28,.72],[1.48,.88],[1.75,.85],[2.25,.25]]
    ].map(([z,...profile])=>profile.map(([x,y])=>[s*x,y,z]));
    for (let i=1; i<fairing.length; i++) {
      for (let j=0; j<3; j++) m.skin(fairing[i-1][j],fairing[i-1][j+1],fairing[i][j+1],fairing[i][j],
        [0x948b7f,white,0xcac1b2][j]);
    }
    for (let i=0; i<4; i++) {
      const z=2.15+i*.39, fall=(z-1.45)*.05;
      m.skin([s*2.30,1.34-fall,z],[s*2.74,.81-fall,z],[s*2.74,.79-fall,z+.21],[s*2.30,1.30-fall,z+.21],dark);
    }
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
      m.skin(fin(.22,.80,depth),fin(.93,.79,depth),fin(.93,.81,depth),fin(.22,.82,depth),metal);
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
  const casing=(a,r,z)=>[Math.cos(a)*r,engineY+Math.sin(a)*r,z];
  for (let i=0; i<4; i++) {
    const a=.16+i*.72, b=a+.67;
    for (let j=0; j<3; j++) {
      const lo=a+(b-a)*j/3, hi=a+(b-a)*(j+1)/3;
      m.skin(casing(lo,1.32,.68),casing(hi,1.32,.68),casing(hi,1.40,2.13),casing(lo,1.40,2.13),i%2 ? 0xb33c30 : 0x9d302a);
      m.skin(casing(lo,1.40,2.13),casing(hi,1.40,2.13),casing(hi,1.35,2.20),casing(lo,1.35,2.20),metal);
    }
  }
  for (let i=0; i<6; i++) {
    const a=i*Math.PI/5;
    m.skin(casing(a,1.28,.58),casing(a+.054,1.28,.58),casing(a+.054,1.36,2.17),casing(a,1.36,2.17),0x6a483d);
    m.skin(casing(a-.06,1.30,.60),casing(a+.09,1.30,.60),casing(a+.09,1.31,.84),casing(a-.06,1.31,.84),metal);
  }
  // Les pétales se recouvrent autour de la sortie chaude.
  for (let i=0; i<18; i++) {
    const a=i*Math.PI/9, b=a+Math.PI/9;
    m.skin(casing(a,1.185,4.35),casing(b-.035,1.185,4.35),casing(b+.02,1.069,5.14),casing(a+.095,1.069,5.14),
      i%3 ? 0x998373 : 0x776b66);
    m.skin(casing(a+.095,1.069,5.14),casing(b+.02,1.069,5.14),
      casing(b-.015,.968,nozzle.z+.04),casing(a+.115,.968,nozzle.z+.04),i%3 ? 0x726867 : 0x57545a);
  }
  for (const [z,r,face] of [[-.83,1.1,-1],[nozzle.z,.94,1]]) {
    const p=(angle,radius,depth)=>[Math.cos(angle)*radius,engineY+Math.sin(angle)*radius,z+face*depth];
    for (let i=0; i<36; i++) {
      const a=i*Math.PI/18,b=(i+1)*Math.PI/18;
      m.skin(p(a,r,0),p(b,r,0),p(b,r*.87,-.08),p(a,r*.87,-.08),dark);
      m.skin(p(a,r*.87,-.08),p(b,r*.87,-.08),p(b,r*.82,-.18),p(a,r*.82,-.18),metal);
      lamps.skin(p(a,r*.82,-.18),p(b,r*.82,-.18),p(b,r*.66,-.24),p(a,r*.66,-.24),i%3 ? 0xff6030 : 0x66302b);
      m.skin(p(a,r*.66,-.24),p(b,r*.66,-.24),p(b,r*.65,-.45),p(a,r*.65,-.45),0x392c2b);
      m.skin(p(a,r*.65,-.44),p(b,r*.65,-.44),p(b+.50,r*.22,-.23),p(a+.50,r*.22,-.23),i%2 ? 0x343135 : 0x7d6e65);
      m.triangle(p(a+.50,r*.22,-.23),p(b+.50,r*.22,-.23),p(0,0,.045),metal);
    }
  }

  const hull = m.mesh({map:panelTexture(),shininess:12});
  // Le reflet suit le regard et le haut de l'appareil, y compris loin de l'équateur.
  const glassMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
    vertexShader:`
      varying vec3 viewNormal, sight, up;
      void main() {
        vec4 eye=modelViewMatrix*vec4(position,1.);
        viewNormal=normalMatrix*normal; sight=-eye.xyz;
        up=normalize(mat3(modelViewMatrix)*vec3(0.,1.,0.));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec3 viewNormal, sight, up;
      void main() {
        vec3 n=normalize(viewNormal), v=normalize(sight);
        float horizon=dot(reflect(-v,n),normalize(up));
        float edge=pow(1.-clamp(dot(n,v),0.,1.),2.);
        float band=1.-smoothstep(.01,.20,abs(horizon-.08));
        vec3 tint=mix(vec3(.24,.14,.10),vec3(.47,.51,.55),smoothstep(-.1,.65,horizon));
        gl_FragColor=vec4(tint+band*vec3(.18,.15,.12),.29+.48*edge+.13*band);
        #include <colorspace_fragment>
      }`});
  hull.add(markings.mesh(),lamps.mesh({},true),new THREE.Mesh(glazing,glassMaterial));
  return hull;
}

function buildCockpit() {
  const m=modelBuilder();
  const outline=[[-1.24,-.96],[-1.26,-.73],[-1.12,-.60],[-.78,-.60],[-.67,-.46],
    [.67,-.46],[.78,-.60],[1.12,-.60],[1.26,-.73],[1.24,-.96]];
  for (let i=0; i<outline.length; i++) {
    const a=outline[i], b=outline[(i+1)%outline.length];
    m.triangle([0,-.83,-1.80],[...a,-1.80],[...b,-1.80],0x38383b);
    m.skin([...a,-1.80],[...b,-1.80],[...b,-2.43],[...a,-2.43],0x514c49);
  }
  m.box([0,-.652,-1.78],[1.40,.33,.10],0x252729);
  m.box([0,-.47,-1.87],[1.40,.044,.21],0x28272a);
  for (const s of [-1,1]) {
    const foot=[s*1.14,-.69,-1.91], elbow=[s*.95,.43,-2.22], crown=[s*.68,.69,-2.27];
    m.beam(foot,elbow,.040,metal); m.beam(elbow,crown,.037,metal);
    m.beam(crown,[s*.76,.78,.05],.033,dark);
    m.beam([s*1.15,-.52,-2.08],[s*.98,-.38,.05],.061,metal);
    m.box([s*1.11,-.72,-.85],[.28,.21,2.13],dark);
    for(let i=0;i<3;i++) {
      const x=s*(.83+i*.10);
      m.box([x,-.69,-1.775],[.077,.066,.053],i===2 ? 0xb47c48 : 0x7d7770);
      m.box([x,-.80,-1.775],[.075,.046,.046],dark);
      m.box([s*1.08,-.59,-1.48+i*.22],[.14,.06,.08],metal);
    }
  }
  m.beam([-.68,.69,-2.27],[.68,.69,-2.27],.037,metal);
  const cockpit = new THREE.Group();
  cockpit.add(m.mesh());
  const panel = document.createElement('canvas'); panel.width=640; panel.height=128;
  const ctx=panel.getContext('2d'), texture=new THREE.CanvasTexture(panel);
  texture.generateMipmaps=false; texture.minFilter=THREE.LinearFilter;
  const display=new THREE.Mesh(new THREE.PlaneGeometry(1.33,.266),new THREE.MeshBasicMaterial({map:texture}));
  display.position.set(0,-.652,-1.725); cockpit.add(display);
  let lastKmh, lastHeight;
  function instruments(speed, clearance) {
    const kmh=Math.round(speed*3.6), height=Math.round(clearance*1000);
    if (kmh===lastKmh && height===lastHeight) return;
    lastKmh=kmh; lastHeight=height;
    ctx.fillStyle='#102025'; ctx.fillRect(0,0,640,128);
    ctx.fillStyle='#58706e'; ctx.fillRect(318,13,2,102);
    function dial(x,name,reading,unit,limit,tint) {
      const cx=x+58, cy=67;
      ctx.lineWidth=7; ctx.strokeStyle='#395053';
      ctx.beginPath(); ctx.arc(cx,cy,38,.68*Math.PI,2.32*Math.PI); ctx.stroke();
      const angle=Math.PI*(.68+1.64*clamp(reading/limit,0,1));
      ctx.strokeStyle=tint; ctx.lineWidth=4;
      ctx.beginPath(); ctx.moveTo(cx,cy); ctx.lineTo(cx+33*Math.cos(angle),cy+33*Math.sin(angle)); ctx.stroke();
      ctx.fillStyle=tint; ctx.fillRect(cx-3,cy-3,6,6);
      ctx.font='15px monospace'; ctx.textAlign='center'; ctx.fillText(String(limit),cx,116);
      ctx.textAlign='left';
      ctx.font='bold 20px monospace'; ctx.fillText(name,x+115,42);
      ctx.font='bold 36px monospace'; ctx.fillStyle='#e2f0e2'; ctx.fillText(reading+' '+unit,x+113,94);
    }
    dial(0,'VITESSE',kmh,'km/h',maxKmh,'#a6d9cd');
    const heightScale=10**Math.max(3,Math.ceil(Math.log10(Math.max(1,height))));
    dial(320,'HAUTEUR SOL',height,'m',heightScale,'#e1ba7d');
    texture.needsUpdate=true;
  }
  return { cockpit, instruments };
}

export function createJet(scene, meanRadius=3389.5) {
  const root = new THREE.Group(), hull = buildAirframe();
  const exhaust = createExhaust(hull,scene,nozzle);
  const airflow = createAirflow(scene);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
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
  const aim = new THREE.Vector3(), flightPath = new THREE.Vector3();
  const viewRotation = new THREE.Quaternion(), viewGoal = new THREE.Quaternion();
  const viewLead = new THREE.Quaternion(), transport = new THREE.Quaternion();
  const origin = new THREE.Vector3();
  let newAim = false, pitchAim = false, viewReady = false;
  let requestedPitch = 0, yawRate = 0;
  let plannedRadius = 0, pilotPitch = 0;
  let radius = 0, bank = 0, incline = 0, thrust = 0;
  function approachAltitude(current, target, dt) {
    const change = (target-current)*(-Math.expm1(-dt*(target>current ? 2.8 : 1.15)));
    return current+clamp(change,-.2*dt,.32*dt);
  }
  function depart(floor) {
    plannedRadius = radius = floor+minClearance;
    pilotPitch=0;
    jet.targetAltitude = (radius-meanRadius)*1000;
    jet.clearance = minClearance;
  }
  const jet = {
    displayRoot: root,
    kind:'jet', cockpit:false, stableHorizon:false, speed:0, targetKmh:cruiseKmh, targetAltitude:0,
    clearance:0, yaw:0, pitch:0, distance:.036, aim, flightPath,
    start() {
      radius=bank=incline=yawRate=0;
      viewReady=false;
      this.clearAim();
      exhaust.reset(); thrust=(cruiseKmh-120)/(maxKmh-120);
      this.targetKmh=cruiseKmh; this.targetAltitude=0; this.speed=this.targetKmh/3.6;
      this.clearance=minClearance; this.distance=.036; this.cockpit=false; this.yaw=this.pitch=0;
      airflow.hide();
      this.centerView=true;
      hull.visible=true; cockpit.visible=false; root.visible=true;
    },
    stop() { root.visible=false; exhaust.reset(); airflow.hide(); },
    get radius() { return radius; },
    get speedFraction() { return clamp((this.speed*3.6-120)/(maxKmh-120),0,1); },
    get fieldOfViewOffset() {
      return reduceMotion.matches ? 0 : 17*this.speedFraction + 4*(thrust-this.speedFraction);
    },
    toggle() {
      this.cockpit=!this.cockpit; hull.visible=!this.cockpit; cockpit.visible=this.cockpit;
      this.yaw=this.pitch=0;
      this.refreshInstruments();
    },
    refreshInstruments() { if (this.cockpit) instruments(this.speed,this.clearance); },
    setSpeed(kmh) { this.targetKmh=clamp(kmh,120,maxKmh); },
    setAltitude(meters) { this.targetAltitude=clamp(meters,-9000,30000); },
    clearAim() { aim.set(0,0,0); newAim=pitchAim=false; requestedPitch=0; },
    pointAt(direction) {
      aim.copy(direction);
      newAim=true;
    },
    beginLook(up,forward,view) {
      if (!this.centerView) return;
      this.centerView=false;
      cameraUp.copy(up);
      if (this.cockpit && !this.stableHorizon) cameraUp.set(0,1,0).applyQuaternion(root.quaternion);
      ahead.copy(forward);
      if (this.cockpit) ahead.set(0,0,-1).applyQuaternion(root.quaternion);
      const basePitch = Math.asin(clamp(ahead.dot(cameraUp),-1,1));
      ahead.projectOnPlane(cameraUp).normalize();
      right.crossVectors(ahead,cameraUp);
      look.set(0,0,-1).applyQuaternion(view);
      this.yaw = Math.atan2(-look.dot(right),look.dot(ahead));
      const elevation = Math.asin(clamp(look.dot(cameraUp),-1,1));
      this.pitch = this.cockpit ? elevation-basePitch : incline*Math.cos(this.yaw)-elevation;
    },
    zoom(factor) { this.distance=clamp(this.distance*factor,.021,.42); },
    fly(dt, up, forward, ground, throttle, turn, climb, boost, brake) {
      if (this.centerView) {
        this.yaw=Math.atan2(Math.sin(this.yaw),Math.cos(this.yaw))*Math.exp(-dt*5);
        this.pitch*=Math.exp(-dt*5);
      }
      if (!radius) depart(ground(up));
      this.setSpeed(this.targetKmh+throttle*280*dt);
      this.setAltitude(this.targetAltitude+climb*180*dt);
      const desiredSpeed=(brake ? 120 : boost ? maxKmh : this.targetKmh)/3.6;
      const demand=clamp((desiredSpeed*3.6-120)/(maxKmh-120)+(desiredSpeed-this.speed)/55,0,1);
      thrust+=(demand-thrust)*(1-Math.exp(-dt*5));
      const speedChange=(desiredSpeed-this.speed)*(1-Math.exp(-dt*(brake ? 1.6 : 1.1)));
      this.speed+=clamp(speedChange,-150*dt,115*dt);
      if (turn || climb) this.clearAim();
      const aiming = aim.lengthSq() > 0;
      const error = aiming ? Math.atan2(aim.dot(right.crossVectors(forward,up)),aim.dot(forward)) : 0;
      const response = -Math.expm1(-9*dt), maxRate = 3.4-.45*this.speedFraction;
      const wantedRate = aiming ? clamp(9*error,-maxRate,maxRate) : turn*maxRate;
      // Intégrer le taux de virage pendant l'image, y compris au moment d'inverser la souris.
      const turnResponse = -Math.expm1(-30*dt);
      const yaw = wantedRate*dt+(yawRate-wantedRate)*turnResponse/30;
      yawRate += (wantedRate-yawRate)*turnResponse;
      forward.applyAxisAngle(up,-yaw);
      if (viewReady && (!aiming || !this.centerView)) {
        // Au clavier et en vue libre, le virage emporte aussi la caméra autour de l'avion.
        transport.setFromAxisAngle(up,-yaw);
        viewLead.premultiply(transport);
        viewRotation.premultiply(transport);
      }
      bank += (yawRate/maxRate*.92-bank)*response;

      if (newAim) {
        const elevation = Math.asin(clamp(aim.dot(up),-1,1));
        const dip = Math.acos(clamp(1-this.clearance/radius,0,1));
        const beyondLevel = Math.max(elevation-.018,-dip-.018-elevation);
        requestedPitch = elevation*THREE.MathUtils.smoothstep(beyondLevel,0,.022);
        pitchAim = beyondLevel > 0;
        newAim=false;
      }
      pilotPitch += (requestedPitch-pilotPitch)*response;
      const pitch = pitchAim ? pilotPitch : incline;
      const travel = this.speed*.001*dt, horizontal = travel*Math.cos(pitch);
      axis.crossVectors(up,forward).normalize();
      const arc=this.speed*.001*Math.cos(pitch)/radius;
      up.applyAxisAngle(axis,arc*dt).normalize();
      forward.applyAxisAngle(axis,arc*dt).normalize();
      transport.setFromAxisAngle(axis,arc*dt);
      if (aiming) aim.applyQuaternion(transport);
      if (viewReady) { viewLead.premultiply(transport); viewRotation.premultiply(transport); }
      const floor=ground(up);
      // Échantillons du relief déjà disponible en avant du nez. Pas de demande réseau supplémentaire.
      const near=ground(ahead.copy(up).applyAxisAngle(axis,arc*.9));
      const far=ground(ahead.copy(up).applyAxisAngle(axis,arc*2.4));
      const safeRadius=Math.max(floor,near-.014,far-.055)+minClearance;
      const previous=radius;
      // Seul le déplacement vertical voulu déplace le palier. Le relief peut soulever l'avion seul.
      const manualRise = travel*Math.sin(pilotPitch);
      const altitude = pitchAim ? clamp(radius+manualRise,meanRadius-9,meanRadius+30)
                                : meanRadius+this.targetAltitude*.001;
      if (pitchAim) {
        // Un piqué arrêté par le relief ne doit pas accumuler une consigne sous le sol.
        if (manualRise>=0 || altitude>=safeRadius) {
          plannedRadius = clamp(plannedRadius+(altitude-radius),meanRadius-9,meanRadius+30);
        }
        this.setAltitude((plannedRadius-meanRadius)*1000);
      } else {
        plannedRadius=approachAltitude(plannedRadius,altitude,dt);
      }
      const target = Math.max(altitude,safeRadius);
      const directPitch = pitchAim && altitude >= safeRadius;
      const next = directPitch ? altitude : approachAltitude(radius,target,dt) + (pitchAim ? 0 : manualRise);
      radius=Math.max(floor+minClearance,next);
      this.clearance=radius-floor;
      const slope=Math.atan2(radius-previous,Math.max(1e-12,horizontal));
      flightPath.copy(forward).multiplyScalar(Math.cos(slope)).addScaledVector(up,Math.sin(slope));
      incline = directPitch && radius===next ? slope
        : incline + (clamp(slope,-.8,.8)-incline)*response;
    },
    pose(up,forward,ground,pos,quat,moving=false,dt=0) {
      if (!moving || !radius) { depart(ground(up)); flightPath.copy(forward); }
      right.crossVectors(forward,up).normalize(); back.copy(forward).negate();
      root.position.copy(up).multiplyScalar(radius);
      root.quaternion.setFromRotationMatrix(basis.makeBasis(right,up,back));
      attitude.setFromEuler(rotation.set(incline,0,-bank,'XZY')); root.quaternion.multiply(attitude);
      if (moving) exhaust.update(dt,root,up,thrust,this.speed);
      cameraUp.copy(up);
      if (this.cockpit && !this.stableHorizon) cameraUp.set(0,1,0).applyQuaternion(root.quaternion);
      if (this.centerView && aim.lengthSq()) {
        look.copy(aim);
      } else {
        look.copy(forward);
        if (this.cockpit) look.set(0,0,-1).applyQuaternion(root.quaternion);
        look.applyAxisAngle(cameraUp,this.yaw);
        right.crossVectors(look,cameraUp).normalize();
        const pitch = this.cockpit ? this.pitch : clamp(incline*Math.cos(this.yaw)-this.pitch,-1.42,1.42);
        look.applyAxisAngle(right,pitch);
      }
      // Près de la verticale, conserver le haut de la vue pour éviter un demi-tour de l'horizon.
      if (viewReady && Math.abs(look.dot(cameraUp)) > .985) cameraUp.set(0,1,0).applyQuaternion(viewRotation);
      viewGoal.setFromRotationMatrix(basis.lookAt(origin,look,cameraUp));
      if (!moving || !viewReady) { viewLead.copy(viewGoal); viewRotation.copy(viewGoal); }
      else {
        // Deux suivis successifs adoucissent aussi le départ et l'inversion d'un mouvement brusque.
        viewLead.slerp(viewGoal,-Math.expm1(-12*dt));
        const angle = viewRotation.angleTo(viewLead);
        viewRotation.rotateTowards(viewLead,Math.min(angle*(-Math.expm1(-10*dt)),2.75*dt));
      }
      viewReady=true;
      quat.copy(viewRotation);
      if (this.cockpit) pos.copy(eye).multiplyScalar(.001).applyQuaternion(root.quaternion).add(root.position);
      else {
        // La même rotation place la caméra et oriente son regard, y compris au retour de la vue libre.
        pos.set(0,Math.sin(.16),Math.cos(.16)).applyQuaternion(quat).multiplyScalar(this.distance).add(root.position);
        pos.setLength(Math.max(pos.length(),ground(pos)+.004));
      }
      if (moving && !reduceMotion.matches) airflow.update(pos, forward, this.speed, this.speedFraction);
      else airflow.hide();
    }
  };
  return jet;
}
