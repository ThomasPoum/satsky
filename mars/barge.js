import * as THREE from './three.module.min.js';
import { buildBargeHull } from './barge-hull.js';
import { bargeExhaust, surfaceMaterial } from './barge-effects.js';

const {clamp,lerp}=THREE.MathUtils;
const TOP_SPEED=500; // m/s, soit 1 800 km/h
const COLS=5, ROWS=9, STEP_X=.034, STEP_Z=.040; // grille de terrain en kilomètres

// L'ombre laisse passer la lumière entre les deux proues et sous les palans.
function makeShadow() {
  const canvas=document.createElement('canvas'); canvas.width=256; canvas.height=512;
  const g=canvas.getContext('2d');
  g.scale(256/(4*STEP_X*1000),512/(8*STEP_Z*1000));
  g.translate(2*STEP_X*1000,4*STEP_Z*1000);
  g.fillStyle='#322820'; g.shadowColor='#322820'; g.shadowBlur=6;
  for (const side of [-1,1]) {
    g.save(); g.scale(side,1); g.beginPath();
    g.moveTo(20,-120); g.lineTo(32,-80); g.lineTo(33,94); g.lineTo(26,120);
    g.lineTo(12,120); g.lineTo(11,70); g.lineTo(12,-70); g.closePath(); g.fill(); g.restore();
  }
  g.fillRect(-21,57,42,49);
  for (const z of [-42,-15,12,39]) { g.fillRect(-8,z-6,16,12); g.fillRect(-14,z-1,28,2); }
  const texture=new THREE.CanvasTexture(canvas);
  const geometry=new THREE.PlaneGeometry(1,1,COLS-1,ROWS-1);
  const mesh=new THREE.Mesh(geometry,surfaceMaterial(texture));
  mesh.name='Ombre de la barge'; mesh.frustumCulled=false; mesh.visible=false;
  return mesh;
}

export function createBarge(scene,camera,sun) {
  const hull=new THREE.Group();
  hull.name='Barge de 240 m'; hull.scale.setScalar(.001); hull.visible=false;
  const {glow,loads,instruments}=buildBargeHull(hull), exhaust=bargeExhaust(hull), shadow=makeShadow();
  const surface=shadow.material.uniforms;
  const fill=new THREE.AmbientLight(0xffefe0,1.35);
  const key=new THREE.DirectionalLight(0xffe6bc,2.1);
  hull.add(fill,key,key.target); scene.add(hull,shadow);
  const vector=()=>new THREE.Vector3();
  const base=vector(), right=vector(), forward=vector(), groundHeading=vector(), normal=vector(), bodyRight=vector();
  const probe=vector(), aim=vector(), viewUp=vector(), heightGrid=new Float64Array(ROWS*COLS);
  const matrix=new THREE.Matrix4(), rotation=new THREE.Quaternion();
  const positions=shadow.geometry.getAttribute('position');
  positions.setUsage(THREE.DynamicDrawUsage);
  const swing=loads.map(()=>new THREE.Vector2());
  let turn=0, pitch=0, bank=0, time=0, climb=0, crest=0, chaseRadius=0, acceleration=0, thrust=0;
  let nextDisplay=0, yawRate=0;
  function resetMotion() {
    time=turn=pitch=bank=climb=crest=chaseRadius=acceleration=thrust=nextDisplay=yawRate=0;
    for (let i=0;i<loads.length;i++) { loads[i].rotation.set(0,0,0); swing[i].set(0,0); }
  }
  const at=(row,col)=>heightGrid[row*COLS+col];
  return {
    displayRoot:hull, kind:'barge', speed:0, cruise:0, radius:0, clearance:0, cockpit:false, yaw:0, pitch:0, distance:.38,
    stableHorizon:false, dustScale:16,
    get fieldOfViewOffset() { return 11*Math.abs(this.speed)/TOP_SPEED; },
    start() {
      resetMotion();
      this.radius=this.speed=this.cruise=0;
      this.cockpit=false; this.pitch=0; this.yaw=-.92; this.distance=.34;
      hull.visible=true; shadow.visible=false;
    },
    stop() { this.speed=this.cruise=0; hull.visible=shadow.visible=false; },
    toggle() {
      this.cockpit=!this.cockpit; this.pitch=0; this.yaw=this.cockpit ? 0 : -.92; nextDisplay=0;
    },
    toggleCruise() { this.cruise=this.cruise || this.speed<.3 ? 0 : this.speed; },
    zoom(factor) { this.distance=clamp(this.distance*factor,.19,1.25); },
    drive(dt,up,heading,radius,throttle,steer,boost,brake) {
      throttle=clamp(throttle,-1,1);
      if (brake || throttle<0) this.cruise=0;
      const manual=throttle<0 ? throttle*20 : throttle*(boost ? TOP_SPEED : 250);
      const target=brake ? 0 : this.cruise ? Math.max(this.cruise,manual) : manual;
      const rate=brake ? 65 : throttle<0 && this.speed>0 ? 53 : !target ? 9 : boost ? 37 : 22;
      const step=clamp(target-this.speed,-rate*dt,rate*dt);
      this.speed+=step;
      acceleration=lerp(acceleration,step/Math.max(.001,dt),1-Math.exp(-dt*3));
      // L'étrave répond avant la poupe. À pleine vitesse, le virage reste large.
      turn=lerp(turn,steer,1-Math.exp(-dt*1.65));
      const speedRatio=Math.abs(this.speed)/TOP_SPEED;
      yawRate=turn*(.33-.19*speedRatio)*(this.speed<-.1 ? -1 : 1);
      heading.applyAxisAngle(up,-yawRate*dt);
      right.crossVectors(up,heading).normalize();
      rotation.setFromAxisAngle(right,this.speed*dt/(1000*(this.radius || radius)));
      up.applyQuaternion(rotation).normalize(); heading.applyQuaternion(rotation).normalize();
      bank=lerp(bank,turn*.105*Math.min(1,speedRatio*2),1-Math.exp(-dt*2));
      const power=clamp(.06+.7*speedRatio+Math.max(0,acceleration)*.014-(brake ? .62 : 0),.04,1);
      thrust=lerp(thrust,power,1-Math.exp(-dt*3.5));
      time+=dt;
    },
    setSurfaceDust(strength) { surface.dust.value=strength; },
    dustContacts(points) {
      const row=this.speed<0 ? 2 : this.speed>40 ? 6 : 5;
      for (let side=0;side<2;side++) {
        const col=side ? 3 : 1;
        points[side].copy(base).addScaledVector(right,(col-2)*STEP_X)
          .addScaledVector(groundHeading,(4-row)*STEP_Z).setLength(at(row,col));
      }
    },
    pose(up,heading,ground,pos,quat,moving=false,dt=0) {
      right.crossVectors(heading,up).normalize();
      groundHeading.copy(heading);
      const groundRadius=ground(up);
      base.copy(up).multiplyScalar(groundRadius);
      shadow.position.copy(base);
      for (let row=0;row<ROWS;row++) for (let col=0;col<COLS;col++) {
        const i=row*COLS+col;
        probe.copy(base).addScaledVector(heading,(4-row)*STEP_Z).addScaledVector(right,(col-2)*STEP_X);
        const r=row===4 && col===2 ? groundRadius : ground(probe);
        heightGrid[i]=r;
        if (moving) {
          probe.setLength(r+.00035).sub(base);
          positions.setXYZ(i,probe.x,probe.y,probe.z);
        }
      }
      const speedRatio=Math.abs(this.speed)/TOP_SPEED;
      const hover=.017+.003*speedRatio+.00038*Math.sin(time*1.35);
      // Lire jusqu'à 2,4 s de trajet, dans la courbe. L'enveloppe des hauteurs fait
      // monter la barge avant un obstacle et évite de plonger dans chaque creux.
      let approach=groundRadius, firstHeight=at(1,2), firstDistance=.12;
      if (Math.abs(this.speed)>1) {
        const sign=Math.sign(this.speed), speedKm=Math.abs(this.speed)*.001;
        const samples=Math.ceil(speedRatio*10)+2;
        for (let i=1;i<=samples;i++) {
          const horizon=2.4*i/samples, distance=.12+speedKm*horizon;
          const halfTurn=yawRate*horizon*.5;
          probe.copy(base).addScaledVector(heading,sign*distance*Math.cos(halfTurn))
            .addScaledVector(right,sign*distance*Math.sin(halfTurn));
          const h=ground(probe);
          const weight=1-THREE.MathUtils.smoothstep(horizon,1.05,2.4);
          approach=Math.max(approach,lerp(groundRadius,h-(distance-.12)*.038,weight));
          if (i===1 && sign>0) { firstHeight=h; firstDistance=distance; }
        }
      }
      const maxPitch=.31-.12*speedRatio;
      const slope=clamp(Math.atan2(firstHeight-at(7,2),firstDistance+.12),-maxPitch,maxPitch)+acceleration*.00064;
      pitch=dt ? lerp(pitch,slope,1-Math.exp(-dt*2.7)) : slope;
      forward.copy(heading).multiplyScalar(Math.cos(pitch)).addScaledVector(up,Math.sin(pitch));
      normal.crossVectors(right,forward).applyAxisAngle(forward,bank).normalize();
      bodyRight.crossVectors(forward,normal).normalize();
      hull.quaternion.setFromRotationMatrix(matrix.makeBasis(bodyRight,normal,probe.copy(forward).negate()));

      // Mesurer sous la proue, le ventre et la poupe, même si le centre survole un creux.
      const grade=-normal.dot(heading)/normal.dot(up), crossGrade=-normal.dot(right)/normal.dot(up);
      let support=at(4,2);
      for (let row=1;row<=7;row++) for (let col=1;col<=3;col++) {
        approach=Math.max(approach,at(row,col));
        support=Math.max(support,at(row,col)-(4-row)*STEP_Z*grade-(col-2)*STEP_X*crossGrade);
      }
      // Garder le sommet en mémoire le temps que les 240 m de coque le franchissent.
      const envelope=Math.max(support,approach+.105*Math.abs(grade)*speedRatio);
      crest=dt && crest>envelope ? lerp(crest,envelope,1-Math.exp(-dt*1.6)) : envelope;
      const desired=crest+hover;
      if (!dt || !this.radius) { this.radius=desired; climb=0; }
      else {
        // Ressort à amortissement critique, exact sur le pas de temps. La vitesse
        // verticale se conserve d'une image à l'autre, y compris au sommet.
        const rate=desired>this.radius ? 2.9 : 2.4;
        const error=this.radius-desired, step=(climb+rate*error)*dt, fade=Math.exp(-rate*dt);
        this.radius=desired+(error+step)*fade; climb=(climb-rate*step)*fade;
        if (this.radius<support+.006) { this.radius=support+.006; climb=Math.max(0,climb); }
      }
      this.clearance=this.radius-at(4,2);
      hull.position.copy(up).multiplyScalar(this.radius);
      const daylight=clamp((up.dot(sun)+.12)*2.8,0,1);
      fill.intensity=.46+1.39*daylight; key.intensity=2.4*daylight;
      key.position.copy(sun).applyQuaternion(rotation.copy(hull.quaternion).invert()).multiplyScalar(100);
      glow.color.setRGB(.72+.28*thrust,.20+.57*thrust,.07+.36*thrust);
      exhaust.power.value=thrust; exhaust.turn.value=turn; exhaust.time.value=time;
      for (let i=0;i<loads.length;i++) {
        const angles=loads[i].rotation, velocity=swing[i], stiffness=5.1+i*.36;
        velocity.x+=(stiffness*(-acceleration*.0033-pitch*.45-angles.x)-2.15*velocity.x)*dt;
        velocity.y+=(stiffness*(-bank*1.1-angles.z)-2.15*velocity.y)*dt;
        angles.x+=velocity.x*dt; angles.z+=velocity.y*dt;
      }
      if (moving) {
        positions.needsUpdate=true;
        const length=clamp(this.clearance,.010,.038);
        const stretch=length/Math.max(.5,up.dot(sun));
        surface.offset.value.set(clamp(sun.dot(right)*stretch,-.029,.029)/(4*STEP_X),
          clamp(sun.dot(heading)*stretch,-.034,.034)/(8*STEP_Z));
        surface.shadow.value=daylight*clamp(.69-this.clearance*2.2,.12,.64);
        surface.day.value=daylight; surface.time.value=time; surface.speed.value=this.speed/TOP_SPEED;
        shadow.visible=true;
      } else shadow.visible=false;

      viewUp.copy(this.cockpit && !this.stableHorizon ? normal : up);
      if (this.cockpit) {
        pos.set(-.0065,.0339,.0617).applyQuaternion(hull.quaternion).add(hull.position);
        aim.copy(this.stableHorizon ? heading : forward).applyAxisAngle(viewUp,this.yaw);
        probe.crossVectors(aim,viewUp).normalize();
        aim.applyAxisAngle(probe,this.pitch-.075).add(pos);
        if (time>=nextDisplay) {
          instruments(Math.round(Math.abs(this.speed)*3.6),Math.round(this.clearance*1000));
          nextDisplay=time+.15;
        }
        chaseRadius=0;
      } else {
        const range=this.distance*Math.max(1,.97/camera.aspect);
        const elevation=.19+this.pitch-.055*speedRatio;
        aim.copy(heading).applyAxisAngle(up,this.yaw);
        pos.copy(hull.position).addScaledVector(up,.025+range*Math.sin(elevation))
          .addScaledVector(aim,-range*Math.cos(elevation));
        const cameraHeight=pos.length();
        chaseRadius=chaseRadius && dt ? lerp(chaseRadius,cameraHeight,1-Math.exp(-dt*8)) : cameraHeight;
        chaseRadius=Math.max(chaseRadius,ground(pos)+.004);
        pos.setLength(chaseRadius);
        aim.copy(hull.position).addScaledVector(up,.035+.018*speedRatio)
          .addScaledVector(heading,.013+.029*speedRatio);
      }
      quat.setFromRotationMatrix(matrix.lookAt(pos,aim,viewUp));
    }
  };
}
