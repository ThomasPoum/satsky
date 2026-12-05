import * as THREE from './three.module.min.js';

// Positions le long du quai, en mètres. L'avant de chaque modèle pointe vers son petit voisin.
const fleet = [
  {id:'light', name:'Rover léger', short:'Rover', x:0, z:0, yaw:1.75, length:6, width:4, height:4, lift:0, speed:144, detail:'Six roues pour se faufiler entre les rochers.'},
  {id:'jet', name:'Jet Alizé', short:'Alizé', x:29, z:-6, yaw:1.98, length:16, width:20, height:4, lift:2, speed:2400, detail:'Des ailes de 20 m pour survoler les canyons.'},
  {id:'heavy', name:'Transporteur', short:'Transporteur', x:73, z:1, yaw:1.62, length:30, width:12, height:12, lift:0, speed:250, detail:'Huit roues et une cabine au-dessus du train avant.'},
  {id:'barge', name:'Barge', short:'Barge', x:238, z:-20, yaw:1.75, length:240, width:67, height:60, lift:13, speed:1800, detail:'Deux proues suspendues au-dessus du sol.'},
];
const quayStart=fleet[0].x-fleet[0].length/2;
const last=fleet[fleet.length-1], quayEnd=last.x+last.length/2;
const quayCenter=(quayStart+quayEnd)/2, quayWidth=(quayEnd-quayStart)*1.1;
const metres = .001;
const vec = () => new THREE.Vector3();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// Ressort amorti. Un nouveau choix garde la vitesse du travelling en cours.
function follow(axis, goal, dt, rate=6) {
  const error = axis.value-goal, step = (axis.velocity+rate*error)*dt, fade = Math.exp(-rate*dt);
  axis.value = goal+(error+step)*fade;
  axis.velocity = (axis.velocity-rate*step)*fade;
}

export function createQuay(scene, camera, getVehicle, ground, groundRevision, board, depart) {
  const $ = id => document.getElementById(id);
  const panel=$('quay'), field=$('quayField'), pins=$('quayPins');
  const pier=new THREE.Group(), matrix=new THREE.Matrix4(), local=new THREE.Matrix4();
  const up=vec(), rail=vec(), back=vec(), anchor=vec(), point=vec(), target=vec(), projected=vec();
  const raycaster=new THREE.Raycaster(), ray=new THREE.Ray(), pointer=new THREE.Vector2();
  const fill=new THREE.AmbientLight(0xffefda,1.45), key=new THREE.DirectionalLight(0xffedcd,2.25);
  pier.add(fill,key,key.target); key.position.set(-.3,.55,.42);
  const stations=fleet.map((v,i)=>{
    const tag=document.createElement('button');
    tag.type='button'; tag.className='quayPin'; tag.textContent=v.short;
    tag.setAttribute('aria-label','Examiner '+v.name); tag.append(document.createElement('i'));
    tag.onclick=()=>select(i); pins.append(tag);
    const box=new THREE.Box3(vec().set(-v.width/2-1,-2,-v.length/2-1),vec().set(v.width/2+1,v.height,v.length/2+1));
    return {v,tag,model:null,lights:[],base:0,floor:0,rise:0,slope:0,cross:0,box,labelWidth:0};
  });
  const shade=document.createElement('canvas'); shade.width=shade.height=64;
  const brush=shade.getContext('2d'), grad=brush.createRadialGradient(32,32,0,32,32,32);
  grad.addColorStop(0,'rgba(24,16,12,.55)'); grad.addColorStop(.64,'rgba(24,16,12,.39)'); grad.addColorStop(1,'rgba(24,16,12,0)');
  brush.fillStyle=grad; brush.fillRect(0,0,64,64);
  const shadowMat=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shade),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const shadowPlane=new THREE.PlaneGeometry(1,1); shadowPlane.rotateX(-Math.PI/2);
  for(const s of stations){
    s.shadow=new THREE.Mesh(shadowPlane,shadowMat);
    s.shadow.scale.set((s.v.length+2)*.0011,1,(s.v.width+2)*.00125); pier.add(s.shadow);
  }
  // Les mêmes bornes, hautes d'un mètre, longent la flotte tous les dix mètres.
  const firstStake=10*Math.floor(quayStart/10), stakeCount=Math.ceil((quayEnd-firstStake)/10)+1;
  const stakes=new THREE.InstancedMesh(new THREE.CylinderGeometry(.00022,.0003,.001,8),new THREE.MeshBasicMaterial({color:0xbd622e}),stakeCount);
  const caps=new THREE.InstancedMesh(new THREE.CylinderGeometry(.00023,.00023,.00024,8),new THREE.MeshBasicMaterial({color:0xffe6b3}),stakeCount);
  pier.add(stakes,caps);
  // Un même équipier en combinaison à chaque poste donne une échelle humaine, même en gros plan.
  const suit=[
    [0,1.05,0,.24,.35,.15,0xe9dfca], [0,1.09,-.16,.19,.28,.14,0xb38b60],
    [0,1.57,0,.20,.21,.19,0xf5ebd7], [0,1.59,.135,.16,.12,.08,0x423e37],
    ...[-1,1].flatMap(side=>[[side*.13,.43,0,.105,.43,.13,0xbf7950],[side*.28,1.04,0,.085,.29,.095,0xdfd1b6]])
  ];
  const crew=new THREE.InstancedMesh(new THREE.SphereGeometry(1,10,8),new THREE.MeshLambertMaterial(),suit.length*fleet.length);
  const tint=new THREE.Color();
  for(let i=0;i<crew.count;i++)crew.setColorAt(i,tint.setHex(suit[i%suit.length][6]));
  pier.add(crew);
  const center={value:quayCenter,velocity:0}, viewWidth={value:quayWidth,velocity:0};
  const angle={value:0,velocity:0}, elevation={value:.24,velocity:0};
  const contacts=new Map(), panGoal=vec(), panOffset=vec();
  const minZoom=.08, maxZoom=4;
  let zoom=1, active=false, overview=true, inspecting=false, index=0, pending=0, refreshIn=0, age=0;
  let orbitAngle=0, orbitElevation=.24, surveyedRevision=-1;
  function terrain(x,z) {
    point.copy(anchor).addScaledVector(rail,x*metres).addScaledVector(back,z*metres);
    return (ground(point)-anchor.length())/metres;
  }
  function survey(initial){
    for (const [i,s] of stations.entries()){
      const {x,z,length,width}=s.v;
      const left=terrain(x-length*.48,z), right=terrain(x+length*.48,z);
      const front=terrain(x,z+width*.45), rear=terrain(x,z-width*.45);
      s.slope=(right-left)/(.96*length); s.cross=(front-rear)/(.9*width);
      s.floor=terrain(x,z);
      s.rise=Math.max(s.floor,(right+left)*.5,(front+rear)*.5);
      if(initial)s.base=s.rise;
      const px=x-length*.32,pz=z+width*.5+1,py=terrain(px,pz);
      suit.forEach(([ox,oy,oz,sx,sy,sz],j)=>{
        local.makeScale(sx*metres,sy*metres,sz*metres).setPosition((px+ox)*metres,(py+oy)*metres,(pz+oz)*metres);
        crew.setMatrixAt(i*suit.length+j,local);
      });
    }
    for(let i=0;i<stakes.count;i++){
      const x=firstStake+i*10,z=12,y=terrain(x,z);
      stakes.setMatrixAt(i,local.makeTranslation(x*metres,(y+.5)*metres,z*metres));
      caps.setMatrixAt(i,local.makeTranslation(x*metres,(y+1)*metres,z*metres));
    }
    stakes.instanceMatrix.needsUpdate=caps.instanceMatrix.needsUpdate=true;
    stakes.computeBoundingSphere(); caps.computeBoundingSphere();
    crew.instanceMatrix.needsUpdate=true; crew.computeBoundingSphere();
  }
  function prepare(s) {
    s.model=getVehicle(s.v.id); s.model.start();
    const root=s.model.displayRoot;
    for(const child of root.children) if(child.isLight && child.visible){child.visible=false;s.lights.push(child);}
    pier.add(root);
    root.rotation.order='ZXY';
  }
  function open(normal,heading,preferred){
    active=true; overview=true; inspecting=false; age=refreshIn=pending=0;
    contacts.clear(); panOffset.set(0,0,0); panGoal.set(0,0,0);
    orbitAngle=angle.value=angle.velocity=elevation.velocity=0; orbitElevation=elevation.value=.24;
    index=Math.max(0,fleet.findIndex(v=>v.id===preferred));
    center.value=quayCenter; viewWidth.value=quayWidth; center.velocity=viewWidth.velocity=0;
    up.copy(normal); anchor.copy(up).multiplyScalar(ground(up));
    back.copy(heading).negate(); rail.crossVectors(up,back).normalize();
    // Ranger les machines le long d'une courbe de niveau et regarder depuis le versant haut.
    const dx=terrain(25,0)-terrain(-25,0), dz=terrain(0,25)-terrain(0,-25);
    if(Math.hypot(dx,dz)>1.5){
      back.multiplyScalar(dz).addScaledVector(rail,dx).normalize(); rail.crossVectors(up,back).normalize();
    }
    pier.position.copy(anchor); pier.quaternion.setFromRotationMatrix(matrix.makeBasis(rail,up,back));
    scene.add(pier); pier.updateMatrixWorld(true);
    survey(true); surveyedRevision=groundRevision(); panel.hidden=false; document.body.classList.add('atQuay');
    stations.forEach(s=>{s.labelWidth=s.tag.offsetWidth;});
    updateCard(); $('quayBoard').focus({preventScroll:true});
  }
  function close(){
    if(!active)return;
    active=false; contacts.clear();
    for(const s of stations){
      if(s.model){
        const root=s.model.displayRoot; s.model.stop(); scene.add(root);
        root.rotation.order='XYZ'; s.lights.forEach(l=>l.visible=true); s.lights.length=0; s.model=null;
      }
      s.tag.style.visibility='hidden';
    }
    pier.removeFromParent(); panel.hidden=true; document.body.classList.remove('atQuay');
  }
  function select(i){
    index=(i+fleet.length)%fleet.length; overview=false; setInspection(false);
  }
  function setInspection(on){
    inspecting=on; contacts.clear(); panGoal.set(0,0,0);
    // Revenir au quai par le chemin court après plusieurs tours du véhicule.
    angle.value-=2*Math.PI*Math.round(angle.value/(2*Math.PI));
    orbitAngle=-.38; orbitElevation=.22; zoom=1;
    if(on)overview=false;
    updateCard();
  }
  function updateCard(){
    const v=fleet[index];
    $('quayName').textContent=v.name;
    $('quayStats').textContent=v.length+' m  ·  '+v.speed.toLocaleString('fr-FR')+' km/h en pointe';
    const gestures=matchMedia('(pointer: coarse)').matches?'Un doigt pour tourner. Deux doigts pour zoomer ou déplacer la vue.':'Glissez pour tourner. Molette pour zoomer. Maj + glisser pour déplacer la vue.';
    $('quayDetail').textContent=inspecting?gestures:v.detail;
    $('quayInspect').setAttribute('aria-pressed',String(inspecting));
    $('quayInspect').textContent=inspecting?'Quitter l’inspection':'Inspecter';
    $('quayZoom').hidden=!inspecting;
    $('quayCloser').disabled=zoom<=minZoom; $('quayFarther').disabled=zoom>=maxZoom;
    $('quayWide').disabled=overview;
    stations.forEach((s,i)=>s.tag.setAttribute('aria-pressed',String(index===i)));
  }
  function pose(dt,outPos,outQ){
    age+=dt; refreshIn-=dt;
    // Quand une tuile plus fine arrive, le sol peut se décaler sous toute la flotte.
    // Déplacer ensemble le quai et la caméra garde leur distance à l'image.
    const radius=ground(up);
    if(Math.abs(radius-anchor.length())>.0001){
      anchor.copy(up).multiplyScalar(radius); pier.position.copy(anchor);
      pier.updateMatrixWorld(true); refreshIn=0; surveyedRevision=-1;
    }
    // Répartir la préparation des quatre modèles pendant l'approche. On réutilise le modèle au départ.
    if(pending<stations.length)prepare(stations[pending++]);
    if(refreshIn<=0 && surveyedRevision!==groundRevision()){
      survey(false); surveyedRevision=groundRevision(); refreshIn=.25;
    }
    const v=fleet[index];
    // En gros plan, viser la passerelle de la barge. Sa coque peut sortir du cadre.
    const aimX=overview?quayCenter:inspecting?v.x+(v.id==='barge'?44:0):v.x+[9,0,-9,-21][index];
    const closeWidth=v.id==='barge'?146:Math.max(v.length,v.width)*1.3;
    const width=overview?quayWidth:inspecting?closeWidth*zoom:[55,79,102,326][index];
    const yaw=inspecting?orbitAngle:overview?0:-.13, pitch=inspecting?orbitElevation:.24;
    if(reduced.matches){center.value=aimX;viewWidth.value=width;angle.value=yaw;elevation.value=pitch;}
    else {
      const rate=inspecting?13:6;
      follow(center,aimX,dt,rate); follow(viewWidth,width,dt,rate);
      follow(angle,yaw,dt,rate); follow(elevation,pitch,dt,rate);
    }
    const blend=1-Math.exp(-7*dt);
    for(const s of stations){
      if(!s.model)continue;
      s.base=THREE.MathUtils.clamp(s.base+(s.rise-s.base)*blend,s.rise-.12,s.rise+.65);
      const body=s.model.displayRoot, v=s.v;
      const hover=v.id==='barge' && !reduced.matches ? .24*Math.sin(age*1.35) : 0;
      body.position.set(v.x*metres,(s.base+v.lift+hover)*metres,v.z*metres);
      body.rotation.set(-Math.atan(s.cross),v.yaw,Math.atan(s.slope),'ZXY');
      s.shadow.rotation.set(-Math.atan(s.cross),0,Math.atan(s.slope),'ZXY');
      s.shadow.position.set(v.x*metres,(s.floor+.18)*metres,v.z*metres);
    }
    // Le même objectif cadre un couple entier. La taille des carrosseries reste fixe.
    let a=stations[0], b=stations[1];
    for(let i=1;i<stations.length-1 && center.value>stations[i].v.x;i++){a=stations[i]; b=stations[i+1];}
    const t=THREE.MathUtils.clamp((center.value-a.v.x)/(b.v.x-a.v.x),0,1);
    const floor=THREE.MathUtils.lerp(a.base,b.base,t);
    const halfAngle=Math.tan(THREE.MathUtils.degToRad(camera.fov*.5));
    const distance=Math.max(viewWidth.value/(2*halfAngle*camera.aspect),viewWidth.value*.35)+2;
    const lookHeight=THREE.MathUtils.lerp(a.v.lift+a.v.height*.38,b.v.lift+b.v.height*.38,t);
    target.copy(anchor).addScaledVector(rail,center.value*metres).addScaledVector(up,(floor+lookHeight)*metres)
      .addScaledVector(back,THREE.MathUtils.lerp(a.v.z,b.v.z,t)*metres);
    panOffset.lerp(panGoal,reduced.matches?1:1-Math.exp(-14*dt));
    target.addScaledVector(rail,panOffset.x*metres).addScaledVector(up,panOffset.y*metres).addScaledVector(back,panOffset.z*metres);
    const radial=distance*Math.cos(elevation.value)*metres;
    outPos.copy(target).addScaledVector(back,radial*Math.cos(angle.value)).addScaledVector(rail,radial*Math.sin(angle.value))
      .addScaledVector(up,distance*Math.sin(elevation.value)*metres);
    const groundClearance=inspecting ? .0008 : .003;
    const floorRadius=ground(outPos)+groundClearance;
    outPos.setLength(Math.max(outPos.length(),floorRadius));
    const station=stations[index];
    if(inspecting && station.model && distance<v.length+v.width+v.height){
      // Si l'œil entre dans la coque, le repousser jusqu'à sa face extérieure.
      const world=station.model.displayRoot.matrixWorld;
      ray.origin.copy(outPos); ray.direction.subVectors(outPos,target).normalize();
      if(ray.direction.dot(up)<0 && outPos.length()-floorRadius<(v.height+2)*metres){
        ray.direction.copy(back).multiplyScalar(Math.cos(angle.value)).addScaledVector(rail,Math.sin(angle.value));
      }
      ray.applyMatrix4(local.copy(world).invert());
      if(station.box.containsPoint(ray.origin) && ray.intersectBox(station.box,point)){
        outPos.copy(point.addScaledVector(ray.direction,.4)).applyMatrix4(world);
        outPos.setLength(Math.max(outPos.length(),ground(outPos)+groundClearance));
      }
    }
    outQ.setFromRotationMatrix(matrix.lookAt(outPos,target,up));
  }
  function labels(w,h){
    if(!active)return;
    const rows=[], compressed=w<600, ceiling=compressed?80:70;
    const inRange=camera.position.distanceTo(anchor)<1.9;
    stations.forEach((s,i)=>{
      const v=s.v;
      projected.set(v.x*metres,(s.base+v.lift+v.height*.85)*metres,v.z*metres).applyMatrix4(pier.matrixWorld).project(camera);
      const x=(projected.x+1)*w/2,y=(1-projected.y)*h/2;
      if(inspecting||!s.model||!inRange||projected.z< -1||projected.z>1||x<0||x>w||y<ceiling||y>h*.87){s.tag.style.visibility='hidden';return;}
      const width=s.labelWidth, left=THREE.MathUtils.clamp(x-width/2,5,w-width-5);
      let top=Math.max(ceiling,y-44);
      for(const row of rows) if(left<row.right+5 && left+width>row.left-5 && Math.abs(top-row.top)<36)top=row.top-37;
      if(top<ceiling && i!==index){s.tag.style.visibility='hidden';return;}
      top=Math.max(ceiling,top); rows.push({left,right:left+width,top});
      s.tag.style.visibility='visible';
      s.tag.style.transform='translate('+Math.round(left)+'px,'+Math.round(top)+'px)';
      projected.set(v.x*metres,(s.base+v.lift+v.height*.35)*metres,v.z*metres).applyMatrix4(pier.matrixWorld).project(camera);
      s.tag.firstElementChild.style.height=Math.max(4,(1-projected.y)*h/2-top-30)+'px';
    });
  }
  function launch(id){
    const station=stations.find(s=>s.v.id===id);
    const from=anchor.clone().addScaledVector(rail,(station?.v.x??0)*metres).addScaledVector(back,(station?.v.z??0)*metres).normalize();
    const heading=rail.clone().multiplyScalar(-Math.sin(station?.v.yaw??Math.PI/2)).addScaledVector(back,-Math.cos(station?.v.yaw??Math.PI/2));
    close(); board(id,from,heading);
  }
  $('quayPrev').onclick=()=>select(index-1); $('quayNext').onclick=()=>select(index+1);
  $('quayWide').onclick=()=>{overview=true;setInspection(false);};
  $('quayInspect').onclick=()=>setInspection(!inspecting);
  function changeZoom(factor){
    zoom=THREE.MathUtils.clamp(zoom*factor,minZoom,maxZoom);
    $('quayCloser').disabled=zoom<=minZoom; $('quayFarther').disabled=zoom>=maxZoom;
  }
  $('quayCloser').onclick=()=>changeZoom(1/1.35);
  $('quayFarther').onclick=()=>changeZoom(1.35);
  field.addEventListener('wheel',e=>{
    if(!inspecting)return;
    e.preventDefault();
    const unit=e.deltaMode===1?16:e.deltaMode===2?field.clientHeight:1;
    const delta=THREE.MathUtils.clamp(e.deltaY*unit*(e.ctrlKey?4:1),-300,300);
    changeZoom(Math.exp(delta*.0016));
  },{passive:false});
  function panView(dx,dy){
    const v=fleet[index], yaw=angle.value, pitch=elevation.value;
    const scale=2*camera.position.distanceTo(target)*Math.tan(THREE.MathUtils.degToRad(camera.fov*.5))/(metres*field.clientHeight);
    const clamp=THREE.MathUtils.clamp, aimBias=v.id==='barge'?44:0;
    panGoal.x=clamp(panGoal.x-scale*(dx*Math.cos(yaw)+dy*Math.sin(yaw)*Math.sin(pitch)),-v.length*.5-aimBias,v.length*.5-aimBias);
    panGoal.y=clamp(panGoal.y+scale*dy*Math.cos(pitch),-v.height*.38,v.height*.62);
    panGoal.z=clamp(panGoal.z+scale*(dx*Math.sin(yaw)-dy*Math.cos(yaw)*Math.sin(pitch)),-v.width*.5,v.width*.5);
  }
  $('quayBoard').onclick=()=>launch(fleet[index].id); $('quayFoot').onclick=()=>launch('foot');
  $('quayExit').onclick=depart;
  field.onpointerdown=e=>{
    if(contacts.size>=(inspecting?2:1) || (e.button!==0 && !(inspecting&&e.button===2)))return;
    contacts.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,pan:e.button===2||e.shiftKey});
    field.setPointerCapture(e.pointerId);
  };
  field.onpointermove=e=>{
    const p=contacts.get(e.pointerId);
    if(!inspecting||!p)return;
    const dx=e.clientX-p.x, dy=e.clientY-p.y;
    if(contacts.size===2){
      const [a,b]=contacts.values(), other=p===a?b:a;
      const before=Math.hypot(p.x-other.x,p.y-other.y), after=Math.hypot(e.clientX-other.x,e.clientY-other.y);
      if(before>2 && after>2)changeZoom(before/after);
      panView(dx*.5,dy*.5);
    }else if(p.pan)panView(dx,dy);
    else {
      orbitAngle-=dx*.007;
      orbitElevation=THREE.MathUtils.clamp(orbitElevation+dy*.005,-1.45,1.54);
    }
    p.x=e.clientX; p.y=e.clientY;
  };
  field.oncontextmenu=e=>{if(inspecting)e.preventDefault();};
  field.onpointercancel=field.onlostpointercapture=e=>contacts.delete(e.pointerId);
  field.onpointerup=e=>{
    const p=contacts.get(e.pointerId);
    if(!p)return;
    const dx=e.clientX-p.startX, dy=e.clientY-p.startY; contacts.delete(e.pointerId);
    if(inspecting)return;
    if(Math.abs(dx)>32 && Math.abs(dx)>Math.abs(dy)*1.25){select(index+(dx<0?1:-1));return;}
    if(Math.abs(dx)+Math.abs(dy)>12)return;
    pointer.set(2*e.clientX/field.clientWidth-1,1-2*e.clientY/field.clientHeight);
    raycaster.setFromCamera(pointer,camera);
    let nearest=Infinity, hit=-1;
    stations.forEach((s,i)=>{
      if(!s.model)return;
      ray.copy(raycaster.ray).applyMatrix4(local.copy(s.model.displayRoot.matrixWorld).invert());
      if(ray.intersectBox(s.box,point)){const d=ray.origin.distanceToSquared(point);if(d<nearest){nearest=d;hit=i;}}
    });
    if(hit>=0)select(hit);
  };
  function keydown(e){
    if(e.metaKey||e.altKey||e.ctrlKey||e.target.closest?.('#nav'))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      const direction=e.key==='ArrowRight'?1:-1; e.preventDefault();
      if(inspecting)orbitAngle+=direction*.18;else select(index+direction);
    }
    if(inspecting && ['+','=','-'].includes(e.key)){e.preventDefault();changeZoom(e.key==='-'?1.2:1/1.2);}
    if(inspecting && (e.key==='ArrowUp'||e.key==='ArrowDown')){
      const step=e.key==='ArrowUp' ? .15 : -.15;
      e.preventDefault(); orbitElevation=THREE.MathUtils.clamp(orbitElevation+step,-1.45,1.54);
    }
    if(e.key==='Escape'){
      e.preventDefault();
      if(inspecting){setInspection(false);$('quayInspect').focus();}
      else depart();
    }
  }
  return {get active(){return active;},get inspecting(){return active&&inspecting;},open,close,pose,labels,keydown};
}
