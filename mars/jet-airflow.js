import * as THREE from './three.module.min.js';

// Des grains suspendus dans l’air donnent un repère proche, même au-dessus d’une plaine.
// Les positions se répètent dans un cube fixe sur Mars. Seule la caméra les traverse.
export function createAirflow(scene) {
  const count = 220, span = .14;
  const positions = new Float32Array(count*6), ends = new Float32Array(count*2);
  for (let i=0; i<count; i++) {
    for (let j=0; j<3; j++) positions[i*6+j] = positions[i*6+j+3] = Math.random()*span;
    ends[i*2+1] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('end',new THREE.BufferAttribute(ends,1));
  const phase = new THREE.Vector3(), trail = new THREE.Vector3();
  const uniforms = { phase:{value:phase}, trail:{value:trail}, strength:{value:0} };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader:`
      uniform vec3 phase, trail;
      uniform float strength;
      attribute float end;
      varying float opacity;
      void main() {
        vec3 p = mod(position-phase+${span/2}, ${span})-${span/2};
        float edge = max(abs(p.x),max(abs(p.y),abs(p.z)));
        vec4 eye = modelViewMatrix*vec4(p+end*trail,1.);
        opacity = strength*(1.-smoothstep(.050,.069,edge))*smoothstep(.002,.012,-eye.z)*(1.-.75*end);
        gl_Position = projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float opacity;
      void main() { gl_FragColor=vec4(.91,.82,.71,opacity); }`
  });
  const streaks = new THREE.LineSegments(geometry,material);
  streaks.name = 'Poussière en vol';
  streaks.frustumCulled = false; streaks.visible = false;
  scene.add(streaks);
  return {
    hide() { streaks.visible=false; },
    update(cameraPosition, forward, speed, fraction) {
      streaks.visible=true; streaks.position.copy(cameraPosition);
      phase.set(cameraPosition.x%span,cameraPosition.y%span,cameraPosition.z%span);
      trail.copy(forward).multiplyScalar(speed*.000008);
      uniforms.strength.value = .12+.36*fraction;
    }
  };
}
