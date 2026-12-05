import * as THREE from './three.module.min.js';
import { cloudStamp } from './vehicle-dust.js?v=3';

// La flamme suit la tuyère. Chaque bouffée de fumée reste là où le jet l'a laissée.
export function createExhaust(hull, scene, nozzle) {
  const time={value:0}, power={value:0};
  const cone=new THREE.CylinderGeometry(.035,.72,1,32,16);
  cone.rotateX(Math.PI/2).translate(0,0,.5);
  const flame=new THREE.Mesh(cone,new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
    uniforms:{time,power},
    vertexShader:`
      uniform float time, power;
      varying float t, angle;
      void main() {
        t=position.z; angle=uv.x*6.283185;
        float wave=sin(24.*t-19.*time+2.*angle)*.05+sin(41.*t-27.*time-angle)*.025;
        vec3 p=position;
        p.xy*=1.+.22*sin(14.*t)+wave+.13*power;
        p.xy+=t*t*vec2(sin(11.*time+t*8.),cos(13.*time+t*9.))*.14;
        p.z*=2.6+13.4*power;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform float time, power;
      varying float t, angle;
      void main() {
        float stream=.5+.5*sin(angle*7.+t*29.-time*18.);
        float knots=.5+.5*cos(t*22.-time*4.);
        vec3 hot=mix(vec3(1.,.52,.17),vec3(1.,.95,.78),.52+.40*knots);
        hot=mix(hot,vec3(.76,.88,1.),smoothstep(.68,1.,power)*(1.-t));
        vec3 color=mix(hot,vec3(1.,.17,.055),smoothstep(.12,.87,t));
        float alpha=(.78+.17*power)*(1.-smoothstep(.13,1.,t))*(.70+.30*stream);
        gl_FragColor=vec4(color,alpha);
      }`
  }));
  flame.name='Plasma Alizé';
  flame.position.copy(nozzle); flame.frustumCulled=false; flame.renderOrder=3; hull.add(flame);

  const capacity=96;
  const quads=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1));
  const centers=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage);
  const puffs=new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage);
  quads.setAttribute('center',centers); quads.setAttribute('puff',puffs);
  const upUniform={value:new THREE.Vector3()};
  const smoke=new THREE.Mesh(quads,new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, uniforms:{time,stamp:{value:cloudStamp()},up:upUniform},
    vertexShader:`
      attribute vec3 center;
      attribute vec4 puff; // naissance, durée, taille en km, angle
      uniform float time;
      uniform vec3 up;
      varying vec2 coord;
      varying float opacity;
      void main() {
        float t=clamp((time-puff.x)/puff.y,0.,1.);
        vec3 p=center+up*(.0018*t*t);
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float size=puff.z*(1.+3.*t);
        opacity=smoothstep(0.,.035,t)*(1.-smoothstep(.22,1.,t))*smoothstep(.4*size,2.*size,-eye.z);
        float a=puff.w+t*.55;
        eye.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*size;
        coord=uv;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform sampler2D stamp;
      varying vec2 coord;
      varying float opacity;
      void main() {
        float grain=texture2D(stamp,coord).r;
        float alpha=grain*opacity*.52;
        if(alpha<.005) discard;
        gl_FragColor=vec4(mix(vec3(.39,.34,.33),vec3(.80,.77,.71),grain),alpha);
      }`
  }));
  smoke.name='Fumée Alizé'; smoke.frustumCulled=false; smoke.renderOrder=2; scene.add(smoke);
  const previous=new THREE.Vector3(), outlet=new THREE.Vector3(), point=new THREE.Vector3();
  let next, count, remainder, primed;
  function reset() {
    primed=false; next=count=remainder=0; time.value=0;
    flame.visible=smoke.visible=false; quads.instanceCount=0;
  }
  reset();
  return {reset, update(dt, root, up, thrust, speed) {
    power.value=thrust; time.value+=dt; flame.visible=true;
    outlet.copy(nozzle); outlet.z+=1.3+6.7*thrust;
    outlet.multiplyScalar(root.scale.x).applyQuaternion(root.quaternion).add(root.position);
    if (!primed || previous.distanceToSquared(outlet)>(.05+speed*.001*dt*1.5)**2) {
      previous.copy(outlet); smoke.position.copy(outlet);
      next=count=remainder=0; quads.instanceCount=0; primed=true;
    }
    if (outlet.distanceToSquared(smoke.position)>.5**2) {
      point.subVectors(smoke.position,outlet);
      for (let i=0; i<count; i++) centers.setXYZ(i,centers.getX(i)+point.x,centers.getY(i)+point.y,centers.getZ(i)+point.z);
      smoke.position.copy(outlet); centers.needsUpdate=true;
    }
    upUniform.value.copy(up);
    const spacing=Math.max(.0038,speed*.001/56);
    const intervals=outlet.distanceTo(previous)/spacing, pending=remainder+intervals;
    let emitted=false;
    for (let i=1; i<=pending; i++) {
      const fraction=(i-remainder)/intervals;
      point.lerpVectors(previous,outlet,fraction).sub(smoke.position);
      centers.setXYZ(next,point.x,point.y,point.z);
      puffs.setXYZW(next,time.value-dt*(1-fraction),1.2+Math.random()*.38,
        (spacing+.002*thrust)*(.88+.24*Math.random()),Math.random()*2*Math.PI);
      next=(next+1)%capacity; count=Math.min(capacity,count+1); emitted=true;
    }
    remainder=pending%1; previous.copy(outlet);
    if (emitted) {
      centers.needsUpdate=puffs.needsUpdate=true;
      quads.instanceCount=count; smoke.visible=true;
    }
  }};
}
