// Un lot de voiles transparents pour le sillage. Les positions sont en kilomètres.
import * as THREE from './three.module.min.js';

let stamp;
export function cloudStamp() {
  if (stamp) return stamp;
  const size = 64, pixels = new Uint8Array(size * size);
  const noise = new Float32Array(32 * 32);
  let seed = 9241;
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise[i] = seed / 4294967296;
  }
  function value(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    let u = x - ix, v = y - iy;
    u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
    const at = (a,b) => noise[(a & 31) + 32 * (b & 31)];
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(ix,iy), at(ix+1,iy), u),
      THREE.MathUtils.lerp(at(ix,iy+1), at(ix+1,iy+1), u), v);
  }
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const u=(x+.5)/size, v=(y+.5)/size;
    const grain=.56*value(4*u+2,4*v)+.31*value(9*u,9*v+3)+.13*value(21*u,21*v);
    const r=Math.hypot(2*u-1,2*v-1)+(grain-.5)*.51;
    const edge=1-THREE.MathUtils.smoothstep(r,.17,.98);
    pixels[y*size+x]=Math.round(255*edge*(.22+.78*grain));
  }
  const texture=new THREE.DataTexture(pixels,size,size,THREE.RedFormat);
  texture.magFilter=THREE.LinearFilter; texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true; texture.needsUpdate=true;
  return stamp=texture;
}

export function createVehicleDust(scene, coarse) {
  const capacity=coarse ? 64 : 112;
  const geometry=new THREE.InstancedBufferGeometry();
  const quad=new THREE.PlaneGeometry(1,1);
  geometry.setIndex(quad.index);
  geometry.setAttribute('position',quad.attributes.position);
  geometry.setAttribute('uv',quad.attributes.uv);
  function attribute(name, width) {
    const attr=new THREE.InstancedBufferAttribute(new Float32Array(capacity*width),width);
    geometry.setAttribute(name,attr.setUsage(THREE.DynamicDrawUsage));
    return attr;
  }
  const origins=attribute('origin',3), velocities=attribute('drift',3);
  const lives=attribute('life',4), spins=attribute('spin',2);
  const uniforms={stamp:{value:cloudStamp()},time:{value:0},up:{value:new THREE.Vector3()},day:{value:1}};
  const material=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, uniforms,
    vertexShader:`
      attribute vec3 origin, drift;
      attribute vec4 life; // naissance, durée, largeur initiale, densité
      attribute vec2 spin;
      uniform float time;
      uniform vec3 up;
      varying vec2 vUv;
      varying float density;
      void main() {
        float age=time-life.x, t=age/max(.01,life.y);
        if(t<0. || t>=1.) { density=0.; vUv=uv; gl_Position=vec4(2.,2.,2.,1.); return; }
        float size=life.z*(.85+2.15*t);
        vec3 center=origin+drift*(1.-exp(-1.3*age))/1.3;
        center-=up*life.z*.18*t*t;
        vec4 eye=modelViewMatrix*vec4(center,1.);
        density=life.w*smoothstep(0.,.045,t)*(1.-smoothstep(.2,1.,t))*smoothstep(.16*size,1.3*size,-eye.z);
        vec3 tangent=drift-up*dot(drift,up);
        vec2 along=(modelViewMatrix*vec4(tangent,0.)).xy;
        float projected=length(along);
        vec2 axis=projected>.00001 ? along/projected : vec2(1.,0.);
        float stretch=1.+1.15*(1.-t)*projected/max(.00001,length(tangent));
        eye.xy+=size*(position.x*stretch*axis+position.y*vec2(-axis.y,axis.x));
        float a=spin.x+t*spin.y;
        vUv=.5+mat2(cos(a),sin(a),-sin(a),cos(a))*(uv-.5);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform sampler2D stamp;
      uniform float day;
      varying vec2 vUv;
      varying float density;
      void main() {
        float grain=texture2D(stamp,vUv).r, alpha=grain*density;
        if(alpha<.006) discard;
        vec3 ochre=mix(vec3(.55,.32,.22),vec3(.82,.59,.43),grain);
        gl_FragColor=vec4(ochre*mix(.09,1.,day),alpha);
      }`
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='Poussière des véhicules'; mesh.frustumCulled=false; mesh.renderOrder=2;
  scene.add(mesh);
  const previous=[new THREE.Vector3(),new THREE.Vector3()];
  const right=new THREE.Vector3(), point=new THREE.Vector3(), velocity=new THREE.Vector3();
  let next, count, budget, lastDeath, previousSpeed, direction;
  function reset(){
    next=count=budget=lastDeath=previousSpeed=direction=0;
    uniforms.time.value=0; geometry.instanceCount=0; mesh.visible=false;
  }
  function rebase(base) {
    // Conserver les anciens nuages dans le repère de Mars lors d'un long trajet.
    point.subVectors(mesh.position,base);
    for(let i=0;i<count;i++) origins.setXYZ(i,origins.getX(i)+point.x,origins.getY(i)+point.y,origins.getZ(i)+point.z);
    mesh.position.copy(base); origins.needsUpdate=true;
  }
  reset();
  return {reset, update(dt, sources, up, forward, speed, scale, strength, daylight, hover=false) {
    if (!strength && !count) {
      budget=direction=0;
      previousSpeed=speed;
      return;
    }
    const now=uniforms.time.value+=dt, motion=Math.abs(speed);
    uniforms.day.value=daylight; uniforms.up.value.copy(up);
    const kick=Math.min(1,Math.abs(speed-previousSpeed)/Math.max(.001,dt)/9);
    previousSpeed=speed;
    if (!strength) {
      budget=direction=0;
      if (now>=lastDeath) reset();
      return;
    }
    const sign=hover && !speed ? 1 : Math.sign(speed);
    if (!count) mesh.position.copy(sources[0]);
    else if (mesh.position.distanceToSquared(sources[0])>1) rebase(sources[0]);
    if (sign!==direction) {
      previous[0].copy(sources[0]); previous[1].copy(sources[1]); direction=sign;
    }
    const intensity=Math.min(1,hover ? .36+motion/190 : motion/(scale<2 ? 19 : 38));
    const rate=((hover ? 5 : 1)+Math.min(22,motion*.68))*(coarse ? .70 : 1)*Math.sqrt(strength);
    const credit=budget+dt*rate, pairs=Math.floor(credit);
    right.crossVectors(forward,up).normalize();
    for(let n=0;n<pairs;n++) {
      const along=(1-budget+n)/(dt*rate);
      for(let side=0;side<2;side++) {
        const outward=side===0 ? -1 : 1, rand=Math.random();
        const width=scale*(.95+intensity*2.15)*(.85+rand*.55);
        point.lerpVectors(previous[side],sources[side],along).sub(mesh.position);
        point.addScaledVector(up,width*.00022).addScaledVector(right,outward*rand*.00018*scale);
        velocity.copy(forward).multiplyScalar(-sign*(.7+intensity*3.6)*Math.sqrt(scale))
          .addScaledVector(right,outward*((hover ? 3.8 : .4)+rand*1.65)*Math.sqrt(scale))
          .addScaledVector(up,(1.2+rand*1.45+intensity*1.45)*Math.sqrt(scale)).multiplyScalar(.001);
        const birth=now-dt*(1-along), lifetime=(1.15+.75*intensity+.38*rand)*(.92+.08*Math.min(4,scale));
        origins.setXYZ(next,point.x,point.y,point.z); velocities.setXYZ(next,velocity.x,velocity.y,velocity.z);
        lives.setXYZW(next,birth,lifetime,width*.001,strength*(.26+.54*intensity+.14*kick));
        spins.setXY(next,Math.random()*2*Math.PI,(Math.random()-.5)*1.3);
        next=(next+1)%capacity; count=Math.min(capacity,count+1); lastDeath=Math.max(lastDeath,birth+lifetime);
      }
    }
    if(pairs) {
      for(const attr of [origins,velocities,lives,spins]) attr.needsUpdate=true;
      geometry.instanceCount=count; mesh.visible=true;
    }
    budget=credit-pairs;
    previous[0].copy(sources[0]); previous[1].copy(sources[1]);
  }};
}
