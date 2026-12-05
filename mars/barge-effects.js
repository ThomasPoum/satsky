import * as THREE from './three.module.min.js';
import { cloudStamp } from './vehicle-dust.js?v=3';

// Les quatre jets partagent leur géométrie. La poussée et le virage règlent la longueur de chacun.
export function bargeExhaust(hull) {
  const uniforms={power:{value:0},turn:{value:0},time:{value:0}};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      uniform float power,turn,time;
      varying vec2 coord;
      varying float thrust;
      void main(){
        coord=uv;
        thrust=clamp(power+turn*sign(instanceMatrix[3].x)*.14,0.,1.);
        float reach=2.+24.*thrust;
        vec3 p=position;
        p.xy*=1.+.045*sin(time*13.+uv.y*17.+uv.x*12.);
        p.z*=reach;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform float time;
      varying vec2 coord;
      varying float thrust;
      void main(){
        float t=1.-coord.y;
        float ripple=.7+.3*cos(t*19.-time*6.+4.*sin(6.283*coord.x));
        float a=(.18+.48*thrust)*(1.-smoothstep(.0,1.,t))*ripple;
        gl_FragColor=vec4(mix(vec3(1.,.69,.34),vec3(.62,.78,.96),smoothstep(.06,.68,t)),a);
      }`
  });
  const plume=new THREE.CylinderGeometry(2.0,.38,1,16,5,true);
  plume.rotateX(-Math.PI/2); plume.translate(0,0,.5);
  const jets=new THREE.InstancedMesh(plume,material,4), pose=new THREE.Matrix4();
  [-22,-15,15,22].forEach((x,i)=>jets.setMatrixAt(i,pose.makeTranslation(x,9,119.98)));
  jets.name='Souffle des propulseurs'; jets.frustumCulled=false; hull.add(jets);
  return uniforms;
}

// Le souffle et l'ombre se projettent ensemble sur le relief, dans une seule passe.
export function surfaceMaterial(footprint) {
  return new THREE.ShaderMaterial({
    uniforms:{footprint:{value:footprint},cloud:{value:cloudStamp()},offset:{value:new THREE.Vector2()},
      day:{value:1},dust:{value:0},shadow:{value:.55},speed:{value:0},time:{value:0}},
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
    vertexShader:`
      varying vec2 coord;
      void main(){coord=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform sampler2D footprint,cloud;
      uniform vec2 offset;
      uniform float day,dust,shadow,speed,time;
      varying vec2 coord;
      void main(){
        float shade=texture2D(footprint,coord+offset).a*shadow;
        vec2 p=(coord-.5)*vec2(136.,320.);
        float side=p.x<0.?-1.:1.;
        vec2 flow=vec2(abs(p.x)-22.,p.y+speed*24.);
        flow.y/=1.+speed*1.1;
        vec2 d=vec2(flow.x,abs(flow.y)-43.);
        float r=length(d*vec2(.95,1.22));
        float phase=fract(time*.66-r*.045+side*.21);
        float crest=sin(phase*3.14159);
        float grain=texture2D(cloud,.5+d/91.+vec2(side*.055*sin(time*.8),.04*cos(time+side))).r;
        float wash=dust*(.09+.35*crest*crest)*smoothstep(3.,11.,r)*(1.-smoothstep(19.,39.,r))*grain;
        float a=wash+shade*(1.-wash);
        if(a<.003) discard;
        vec3 sand=mix(vec3(.54,.32,.20),vec3(.82,.59,.40),grain);
        gl_FragColor=vec4((sand*wash*mix(.09,1.,day)+vec3(.12,.085,.064)*shade*(1.-wash))/a,a);
      }`
  });
}
