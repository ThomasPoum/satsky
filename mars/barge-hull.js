import * as THREE from './three.module.min.js';
const {lerp}=THREE.MathUtils;

// Coque de 240 m. Le pont est en mètres, la proue vers −Z.
export function buildBargeHull(root) {
  const bone=0xd7c8ac, chalk=0xefe3c9, tan=0xa49378, rust=0x984f3e;
  const oxide=0x723e31, iron=0x434648, charcoal=0x292e31, brass=0xe0a44c, glass=0x314854;
  const metal=new THREE.MeshLambertMaterial();
  const block=new THREE.BoxGeometry(), tube=new THREE.CylinderGeometry(1,1,1,12);
  const transform=new THREE.Object3D(), delta=new THREE.Vector3(), vertical=new THREE.Vector3(0,1,0);
  const fixed=new Map(), loads=[], tint=new THREE.Color();
  let batches=fixed;
  function instance(shape, color) {
    if (!batches.has(shape)) batches.set(shape,[]);
    transform.updateMatrix();
    batches.get(shape).push({matrix:transform.matrix.clone(),color});
  }
  function box(x,y,z,w,h,d,color,rx=0,ry=0,rz=0) {
    transform.position.set(x,y,z); transform.scale.set(w,h,d); transform.rotation.set(rx,ry,rz);
    instance(block,color);
  }
  function pipe(x,y,z,ex,ey,ez,r,color) {
    delta.set(ex-x,ey-y,ez-z);
    transform.position.set((x+ex)/2,(y+ey)/2,(z+ez)/2);
    transform.scale.set(r,delta.length(),r);
    transform.quaternion.setFromUnitVectors(vertical,delta.normalize());
    instance(tube,color);
  }
  function rail(x,y,from,to) {
    for (const h of [.56,1.12]) pipe(x,y+h,from,x,y+h,to,.085,brass);
    const spans=Math.ceil((to-from)/3.2);
    for (let i=0;i<=spans;i++) {
      const z=from+(to-from)*i/spans;
      box(x,y+.56,z,.14,1.12,.14,brass);
    }
  }
  function assemble(parts,parent) {
    for (const [shape,items] of parts) {
      const mesh=new THREE.InstancedMesh(shape,metal,items.length);
      items.forEach(({matrix,color},i)=>{
        mesh.setMatrixAt(i,matrix); mesh.setColorAt(i,tint.setHex(color).convertLinearToSRGB());
      });
      parent.add(mesh);
    }
  }
  // Les six faces de chaque tronçon portent leurs propres plaques, joints et rivets.
  const plate=document.createElement('canvas'); plate.width=plate.height=256;
  const g=plate.getContext('2d');
  g.fillStyle='#efece5'; g.fillRect(0,0,256,256);
  let seed=412;
  const random=() => ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (let i=0;i<800;i++) {
    g.fillStyle=i%4 ? 'rgba(80,56,38,.09)' : 'rgba(255,255,255,.55)';
    g.fillRect(random()*256,random()*256,.5+random()*8,.6+random()*1.4);
  }
  for (let i=0;i<110;i++) {
    const x=random()*256, y=i%2 ? random()*6 : 249+random()*7;
    g.fillStyle='rgba(78,66,55,.38)'; g.fillRect(x,y,1+random()*13,1+random()*2);
  }
  g.strokeStyle='#a49c90'; g.lineWidth=1.6;
  g.strokeRect(1,1,254,254); g.strokeRect(17,26,98,84);
  for (const y of [5,249]) for (let x=8;x<250;x+=22) {
    g.fillStyle='#999184'; g.fillRect(x,y,2,2);
  }
  const skin=new THREE.CanvasTexture(plate);
  skin.wrapS=skin.wrapT=THREE.RepeatWrapping; skin.colorSpace=THREE.SRGBColorSpace;
  const shell=new THREE.MeshLambertMaterial({map:skin,vertexColors:true,side:THREE.DoubleSide});
  const vertices=[], colors=[], uvs=[];
  function face(a,b,c,d,color,length,width) {
    tint.setHex(color).convertLinearToSRGB();
    for (const p of [a,b,d,b,c,d]) { vertices.push(...p); colors.push(tint.r,tint.g,tint.b); }
    uvs.push(0,0,width,0,0,length,width,0,width,length,0,length);
  }
  // Les coques s'affinent aux deux bouts. Le dessus ivoire surplombe une ceinture de plaques sombres.
  const sections=[// z, centre transversal, demi-largeur, hauteur du fond, hauteur du pont
    [-120,20,.5,11,12],[-108,21,5,6.6,13],[-84,22,8.5,2.4,14.4],[-68,22,10,1,15],
    [-54,22,10.5,.3,15],[-47,22,10.5,0,15],[-40,22,10.5,0,15],[-14,22,10.5,0,15],
    [16,22,10.5,0,16],[47,22,10.5,0,16],[70,22,11,0,17],[91,21,11,.5,17],
    [108,20,10,2,16],[116.5,19,8.5,4,14]
  ];
  for (const side of [-1,1]) {
    const rings=sections.map(([z,c,w,lo,hi])=>{
      const x=side*c;
      const bevel=Math.min(3,(hi-lo)*.25);
      return [[x-.70*w,lo,z],[x+.70*w,lo,z],[x+w,lo+bevel,z],[x+w,hi-bevel*.7,z],
        [x+w*.74,hi,z],[x-w*.74,hi,z],[x-w,hi-bevel*.7,z],[x-w,lo+bevel,z]];
    });
    for (let i=1;i<rings.length;i++) {
      const a=rings[i-1], b=rings[i], stripe=i===5 || i===7 || i===12;
      const paints=[charcoal,iron,stripe?rust:bone,stripe?rust:chalk,stripe?rust:bone,
        stripe?rust:chalk,stripe?rust:bone,iron];
      for (let j=0;j<a.length;j++) {
        const k=(j+1)%a.length;
        // Sens extérieur des normales sur les deux coques.
        face(a[k],b[k],b[j],a[j],paints[j],Math.hypot(a[k][0]-a[j][0],a[k][1]-a[j][1])/8,
          (sections[i][0]-sections[i-1][0])/10);
      }
      if (i>=2 && i<=4) {
        // Trappes et bandes obliques suivent le flanc incliné de la proue.
        const upper=side>0 ? 3 : 6, lower=side>0 ? 2 : 7;
        const edge=(t,h)=>{
          const point=a[lower].map((v,k)=>lerp(lerp(v,a[upper][k],h),lerp(b[lower][k],b[upper][k],h),t));
          point[0]+=.09*side; return point;
        };
        for (const t of [.22,.48,.74]) {
          face(edge(t,.27),edge(t+.14,.27),edge(t+.19,.68),edge(t+.05,.68),tan,1,1);
          face(edge(t+.02,.68),edge(t+.18,.68),edge(t+.18,.76),edge(t+.02,.76),iron,1,1);
        }
      }
    }
    for (const index of [0,rings.length-1]) {
      const ring=rings[index];
      for (let j=1;j<ring.length-1;j++) face(ring[0],ring[j],ring[j+1],ring[0],iron,1,1);
    }
    const x=side*22;
    // Galeries extérieures, hublots, portes de service et panneaux de visite.
    box(side*32.8,8,7,1.6,.5,123,iron); rail(side*33.5,8.25,-53,67);
    for (let z=-47;z<=60;z+=5) {
      box(side*32.53,11.4,z,.3,1.42,3.35,charcoal);
      box(side*32.72,11.5,z,.12,.87,2.65,(z+47)%4===0 ? brass : glass);
    }
    for (const z of [-35,10,48]) {
      box(side*32.76,9.45,z,.3,2.35,1.35,iron);
      box(side*32.94,9.64,z,.1,.76,.72,brass);
    }
    for (const [z,y] of [[-75,14.9],[-65,15],[-55,15],[-12,15.2],[29,16],[39,16],[55,16.5],[83,17]]) {
      box(x,y+.16,z,6,.45,4.7,tan);
      for (let j=-2;j<=2;j++) box(x,y+.45,z+j*.65,5,.22,.33,iron);
    }
    // Les pods de sustentation et leurs ouïes restent visibles sous le bord du pont.
    for (const z of [-72,-24,24,71,99]) {
      box(x,1.5,z,12,3,11,charcoal);
      for (const dx of [-3,0,3]) box(x+dx,.15,z,1.1,.3,7,brass);
    }
    // Treuils, passerelle supérieure et arches qui portent les conteneurs.
    box(side*11,18,4,2.2,.6,105,oxide); rail(side*10.15,18.3,-48,56);
    for (const z of [-42,-15,12,39]) {
      box(side*12.3,17,z,2,6,2.4,rust);
      pipe(x,15,z-5,side*12,20,z,.55,rust);
    }
    // Nervures du blindage, renfoncements et feux de manœuvre sous le balcon.
    for (let z=-55;z<=72;z+=9) {
      box(side*32.22,5.1,z,.72,3.8,.52,tan,0,0,side*.14);
      box(side*32.55,5.3,z+2.6,.38,1.24,3.1,iron);
    }
    for (let z=-96;z<=-75;z+=5) {
      const edge=side*(27.6+(z+96)*.125);
      box(edge,11.3,z,.5,.75,2.3,brass);
    }
    for (const z of [-39,29,62]) {
      box(x,16.6,z,5.8,1,6.1,bone);
      pipe(x,17,z,x,17.4,z,2.15,iron); pipe(x,17.4,z,x,17.65,z,1.82,tan);
    }
    // Deux chaînes d'amarrage courent du cabestan aux écubiers de proue.
    pipe(x,15.3,-53,x,16.75,-53,1.8,iron);
    for (const dx of [-1.25,1.25]) {
      pipe(x+dx,15.9,-54,x+dx,14.4,-83,.18,charcoal);
      pipe(x+dx,14.4,-83,x+dx*.6,13.3,-103,.18,charcoal);
    }
  }
  // Quatre palans, leurs câbles et les quatre cadres de fret dans la cale ouverte.
  for (const [i,z] of [-42,-15,12,39].entries()) {
    box(0,19.5,z,26,1.8,2,rust);
    box(0,21.8,z,25,.5,1.2,oxide);
    for (let x=-12;x<12;x+=4) pipe(x,20,z,x+4,21.8,z,.27,rust);
    for (const x of [-7,7]) {
      pipe(x-.95,19.3,z,x+.95,19.3,z,1.12,iron);
      pipe(x-1.08,19.3,z,x-.95,19.3,z,1.23,brass);
    }
    // Chaque charge pivote au niveau du treuil, câbles et caisse d'un seul tenant.
    const load=new THREE.Group(); load.position.set(0,19,z); root.add(load); loads.push(load);
    batches=new Map();
    for (const x of [-7,7]) for (const dz of [-5,5])
      pipe(x,0,0,x,-7.6,dz,.16,charcoal);
    if (i===1 || i===3) {
      for (const x of [-3.6,3.6]) {
        pipe(x,-10.5,-5.7,x,-10.5,5.7,2.95,i===1 ? chalk : rust);
        for (const z of [-4,0,4]) pipe(x,-10.5,z,x,-10.5,z+.3,3.06,iron);
      }
      box(0,-13.3,0,15.7,.45,12.4,iron);
    } else box(0,-10.4,0,15.2,5.6,12,i===0 ? brass : tan);
    for (const x of [-7.8,7.8]) for (let j=-4;j<=4;j+=2)
      box(x,-10.4,j,.28,5.8,.24,iron);
    for (const dz of [-5.8,5.8]) box(0,-7.52,dz,16,.55,.65,iron);
    assemble(batches,load); batches=fixed;
  }
  function deckhouse(x,z,w,d,bottom,top,inset,color) {
    function ring(width,depth,y) {
      const a=width/2,b=depth/2,c=Math.min(3.2,a*.2,b*.2);
      return [[-a+c,-b],[a-c,-b],[a,-b+c],[a,b-c],[a-c,b],[-a+c,b],[-a,b-c],[-a,-b+c]]
        .map(([dx,dz])=>[x+dx,y,z+dz]);
    }
    const foot=ring(w,d,bottom), roof=ring(w-2*inset,d-2*inset,top);
    for (let i=0;i<8;i++) {
      const j=(i+1)%8;
      face(foot[i],roof[i],roof[j],foot[j],color,(top-bottom)/4,Math.hypot(foot[i][0]-foot[j][0],foot[i][2]-foot[j][2])/5);
      face(roof[j],roof[i],[x,top,z],[x,top,z],color,1,1);
    }
  }
  // Château arrière décalé à bâbord. Depuis la timonerie, le regard passe au-dessus des proues.
  deckhouse(0,83,44,47,6.5,15.5,2,tan);
  box(-7,17,80,40,4,41,iron);
  deckhouse(-9,78,33,35,18.65,24.35,1.1,bone);
  deckhouse(-9,76,34,35,24.4,25.8,.4,oxide);
  deckhouse(-9,75,28,28,25.5,30.7,.8,tan);
  // Contreforts inclinés du château et coursives habitées à deux hauteurs.
  for (const side of [-1,1]) {
    const x=-9+side*15;
    for (const z of [65,74,83,90]) {
      pipe(x+side*3.1,17,z,x-side*1.7,29.8,z,1.25,bone);
      box(x+side*1.1,23,z,.7,1.45,3.6,glass);
    }
    box(x+side*1.8,24.5,78,2.1,.35,32,tan);
    rail(x+side*2.6,24.68,62,94);
    for (let z=65;z<87;z+=4) box(-9+side*13.6,28.9,z,.32,1,2.7,glass);
  }
  for (let x=-21;x<=5;x+=4.2) {
    box(x,21.8,95.2,2.8,1.25,.45,glass);
    box(x,27.8,88.6,2.8,1.15,.42,glass);
  }
  box(-9,31.2,72,35,1.25,32,bone);
  box(-9,36.4,72,36,1.3,33,chalk);
  box(-9,34.1,86.8,33,4.7,.8,iron);
  for (let x=-24;x<=6;x+=5) {
    box(x,33.85,56.9,.45,4.5,.6,iron,-.13);
    box(x+1.9,34.55,87.3,3,1.1,.24,glass);
  }
  for (const x of [-25.7,7.7]) for (let z=59;z<86;z+=5)
    box(x,33.8,z,.5,4.7,.55,iron);
  // Verre à face unique : la vue depuis le siège reste dégagée.
  const pane=new THREE.Mesh(new THREE.PlaneGeometry(33,4),new THREE.MeshLambertMaterial({
    color:new THREE.Color(glass).convertLinearToSRGB(),emissive:0x182b31
  }));
  pane.position.set(-9,33.8,56.97); pane.rotation.y=Math.PI; root.add(pane);
  for (const side of [-1,1]) {
    const window=new THREE.Mesh(new THREE.PlaneGeometry(28,4),pane.material);
    window.rotation.y=side*Math.PI/2; window.position.set(-9+side*16.5,33.8,72); root.add(window);
  }
  box(-9,32.45,58.4,26,.8,1.8,iron);
  box(-6.3,33.07,58.73,1.64,.53,.12,charcoal,-.48);
  for (const x of [-18,-14,-9,-4,0]) {
    box(x,32.92,58.5,1.5,.14,.72,glass);
    for (let j=0;j<5;j++) box(x-.49+j*.24,33.02,58.72,.1,.07,.12,j===3 ? brass : tan);
  }
  for (const x of [-18,-9,0]) {
    pipe(x,37.05,79,x,37.45,79,2.3,tan);
    box(x,37.6,79,2,.25,.25,iron);
  }
  for (const [x,z,height] of [[-21,82,13],[-15,82,8],[4,78,6]]) {
    pipe(x,37,z,x,37+height,z,.22,iron); box(x,37+height,z,.55,.5,.55,brass);
  }
  pipe(-15,37,66,-15,41,66,.65,iron);
  const dish=new THREE.Mesh(new THREE.SphereGeometry(3.2,20,6,0,Math.PI*2,0,.98),
    new THREE.MeshLambertMaterial({color:0xc2b498,side:THREE.DoubleSide}));
  dish.position.set(-15,43,66); dish.rotation.z=2.14; root.add(dish);
  pipe(-17,41.4,66,-20,43.2,66,.13,iron);
  // Radiateurs à lamelles et conduites autour des quatre sorties arrière.
  for (const side of [-1,1]) {
    const x=side*20;
    box(x,16.75,102,13,2.8,16,iron);
    for (let z=95;z<=110;z+=1.65) box(x,18.3,z,12,.72,.72,tan,-.33);
    for (const dx of [-4,0,4]) {
      pipe(x+dx,16.6,93,x+dx,18.5,88,.58,oxide);
      pipe(x+dx,18.5,88,x+dx,18.5,83,.58,tan);
    }
  }
  for (const x of [-18,-11]) {
    pipe(x,19.5,91,x,19.5,107,2.1,bone);
    for (const z of [92,96,102,106]) pipe(x,19.5,z,x,19.5,z+.42,2.25,rust);
  }
  // Escalier entre le pont d'amarrage et le premier étage.
  for (let i=0;i<22;i++) box(9,15.9+i*.27,58+i*.43,2.6,.19,.55,tan);
  for (const x of [7.6,10.4]) pipe(x,17,58,x,22.7,67.1,.09,brass);
  box(15,17.4,80,12,.5,34,bone); rail(20.8,17.65,63,97);
  // Rover de servitude de six mètres, sanglé sur le pont tribord.
  box(15,18.95,79,3.2,1.2,5.7,chalk); box(15,19.85,79,2.6,1,2.4,glass);
  box(15,20.44,79,2.9,.22,2.7,bone); box(15,19.59,77.1,2.8,.23,1.65,brass);
  for (const x of [13.35,16.65]) for (const z of [77,79,81]) {
    pipe(x-.28,18.45,z,x+.28,18.45,z,.79,charcoal);
    pipe(x-.30,18.45,z,x+.30,18.45,z,.37,tan);
  }
  // Propulseurs arrière protégés par une couronne et des ailettes.
  const glow=new THREE.MeshBasicMaterial({color:0xe29253});
  const nozzle=new THREE.CylinderGeometry(1,1,1,24);
  for (const x of [-22,-15,15,22]) {
    pipe(x,9,113,x,9,119,3.45,iron);
    pipe(x,9,118.8,x,9,119.7,2.93,charcoal);
    const core=new THREE.Mesh(nozzle,glow);
    core.rotation.x=Math.PI/2; core.scale.set(2.1,.22,2.1); core.position.set(x,9,119.8); root.add(core);
    for (const dx of [-1,0,1]) box(x+dx,9,119.97,.23,3.75,.06,iron);
  }
  assemble(fixed,root);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); geo.computeVertexNormals();
  root.add(new THREE.Mesh(geo,shell));
  // Pochoir sur le flanc et sur le toit, lisible depuis la caméra de poursuite.
  const sign=document.createElement('canvas'); sign.width=768; sign.height=192;
  const ink=sign.getContext('2d');
  ink.fillStyle='#774136'; ink.fillRect(0,0,14,192); ink.fillRect(26,0,6,192);
  ink.font='900 110px sans-serif'; ink.fillStyle='#403d38'; ink.fillText('ARÈS  /  07',54,112,690);
  ink.font='bold 34px monospace'; ink.fillText('EXPÉDITION   •   MARS',60,167);
  const seal=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(sign),transparent:true,depthWrite:false});
  for (const side of [-1,1]) {
    const mark=new THREE.Mesh(new THREE.PlaneGeometry(19,4.7),seal);
    mark.position.set(side*32.54,5.4,-20); mark.rotation.y=side*Math.PI/2; root.add(mark);
  }
  const roof=new THREE.Mesh(new THREE.PlaneGeometry(13,3.2),seal);
  roof.rotation.x=-Math.PI/2; roof.position.set(-7,37.07,62); root.add(roof);

  const screen=document.createElement('canvas'); screen.width=512; screen.height=144;
  const ctx=screen.getContext('2d'), texture=new THREE.CanvasTexture(screen);
  const display=new THREE.Mesh(new THREE.PlaneGeometry(1.48,.42),new THREE.MeshBasicMaterial({map:texture}));
  display.position.set(-6.3,33.10,58.8); display.rotation.x=-.48; root.add(display);
  let shownSpeed,shownHeight;
  function instruments(speed,height) {
    if (speed===shownSpeed && height===shownHeight) return;
    shownSpeed=speed; shownHeight=height;
    ctx.fillStyle='#152425'; ctx.fillRect(0,0,512,144);
    ctx.textAlign='left'; ctx.fillStyle='#c2cec1'; ctx.font='bold 21px monospace';
    ctx.fillText('VITESSE',18,32); ctx.fillText('SOUS COQUE',302,32);
    ctx.fillStyle='#ffcf80'; ctx.font='bold 67px monospace'; ctx.fillText(speed,15,116); ctx.fillText(height,299,116,122);
    ctx.font='bold 24px monospace'; ctx.fillText('km/h',193,113); ctx.fillText('m',452,113);
    texture.needsUpdate=true;
  }
  return {glow,loads,instruments};
}
