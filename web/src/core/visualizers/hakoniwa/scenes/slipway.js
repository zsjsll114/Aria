import { THREE } from '../threeRef.js';
import { layers,lighting,noise,plaque,lifecycle,TAU } from '../props/fieldCraft.js';
import { oakSurface } from '../assets/fieldFinishes.js';
import { buildHull } from '../props/slipwayHull.js';

function ways({stone,timber,steel,water,paint},ultra) {
    // Stone quay is stepped into the tidal basin; the section below the coping
    // is marked by dark wet joints. The rail bed can be read under the cradle.
    stone.soft(0x807963,0,-0.22,-0.965,10.4,0.63,5.91,0.34);
    stone.soft(0x617a70,0,-0.34,2.55,10.48,0.44,2.36,0.31);
    water.soft(0x548e8c,-0.02,-0.073,2.69,10.31,0.115,1.97,0.24);
    for(let row=0;row<2;row++) for(let k=0;k<20;k++){
        const x=-4.92+k*0.51+(row%2)*0.21;
        stone.box(row===0?0x627469:0xb5a388,x,0.012+row*0.127,1.98,0.495,0.122,0.35);
    }
    for(let i=0;i<25;i++) {
        const x=-4.93+i*0.41;
        timber.box(i%4===0?0x907453:0x7c664e,x,0.138,-0.52,0.27,0.12,3.02);
        for (const z of [-1.54,0.5])steel.box(0x7c694f,x,0.207,z,0.21,0.035,0.18);
    }
    for(const z of [-1.54,0.5]){
        steel.box(0x524f47,0,0.223,z,10.15,0.08,0.13);steel.box(0x928d79,0,0.274,z,10.15,0.037,0.079);
    }
    for(let i=0;i<48;i++){
        const x=-4.78+9.52*noise(i+1),z=2.29+noise(i+60)*1.12;
        water.face(i%3?0x73aa9e:0xb1ceaa,[x,-0.012,z],[x+0.12,-0.012,z-0.033],[x+0.31,-0.012,z-0.012],[x+0.12,-0.012,z-0.003]);
    }
    for(let i=0;i<6;i++) {
        const x=-4.41+i*1.68;
        timber.turned(x,-0.47,2.34,[[0,0.095,0x534d40],[0.57,0.1,0x5d6454],[0.62,0.11,0x8b7353],[0.81,0.117,0x74583e],[0.84,0.001,0xcbab73]],10);
        if(i%2===0) {
            const g=new THREE.TorusGeometry(0.168,0.053,7,16);
            paint.add(g,0x3d494a,x,0.07,2.48);
        }
    }
    const pebble = ultra ? new THREE.IcosahedronGeometry(1,0) : null;
    if(pebble)for(let i=0;i<85;i++){
        const x=-5+10*noise(150+i),z=-2.12-1.22*noise(300+i);
        stone.add(pebble,i%2?0xb7a68b:0x97907b,x,0.102,z,0.06,0.018,0.036);
    }
}

function equipment({steel,timber,paint},ultra) {
    const blue=0x387775, edge=0x8fb1a2, red=0xad5039, rust=0x986142;
    // Fixed derrick: upper struts meet at a sheave, with a return line
    // running to the split-cheek winding drum below.
    const cx=-2.46,cz=-2.42,top=[cx,4.49,cz],tip=[0.1,4.94,-0.72];
    for(const dx of [-0.44,0.44]) for(const dz of [-0.36,0.36]){
        const foot=[cx+dx,0.25,cz+dz];steel.beam(blue,foot,[cx+dx*0.19,4.43,cz+dz*0.2],0.136,0.15);
        steel.box(rust,foot[0],0.17,foot[2],0.47,0.15,0.46);
    }
    for(let k=0;k<6;k++){
        const y=0.66+k*0.56,w=0.415-k*0.047;
        steel.beam(edge,[cx-w,y,cz+w*0.71],[cx+w-0.047,y+0.56,cz+(w-0.047)*0.71],0.061);
        steel.beam(blue,[cx-w,y,cz+w*0.71],[cx+w,y,cz+w*0.71],0.076);
    }
    for(const d of [-1,1]){
        steel.beam(blue,[cx+d*0.16,2.54,cz],[tip[0]+d*0.115,tip[1],tip[2]],0.14,0.18);
        steel.rod(0x454b45,[top[0]+d*0.09,4.6,cz],[tip[0]+d*0.09,4.98,tip[2]],0.021,7);
    }
    steel.rod(red,[0,4.9,-0.72],[0.18,4.9,-0.72],0.18,18);
    for(const x of [0.05,0.15]) steel.rod(0x474a43,[x,4.9,-0.72],[x,3.38,-0.72],0.014,6);
    paint.oval(red,0.1,3.34,-0.72,0.13,0.195,0.092);
    steel.pipe(0x4a4b42,0.034,[[0.1,3.19,-0.72],[0.1,3.05,-0.72],[0.25,3.035,-0.72],[0.31,3.13,-0.72]],9);
    steel.rod(0x584e42,[cx-0.39,0.98,cz+0.16],[cx+0.39,0.98,cz+0.16],0.24,16);
    for(const x of [cx-0.36,cx+0.36])steel.rod(red,[x,0.98,cz+0.16],[x+0.049,0.98,cz+0.16],0.34,18);
    for(let i=0;i<(ultra?17:10);i++)steel.rod(0xa48958,[cx-0.29+i*(ultra?0.036:0.061),0.98,cz+0.16],[cx-0.269+i*(ultra?0.036:0.061),0.98,cz+0.16],0.25,15);
    // Workbench, a half planed plank, stool and a coil wound flat on the dock.
    for(const x of [1.4,3.83]) for(const z of [-2.28,-2.96]) timber.box(0x875c3d,x,0.63,z,0.14,0.99,0.15);
    for(let j=0;j<5;j++) timber.box(j%2?0xb27d4f:0xcf9c69,2.62,1.16,-2.98+j*0.177,2.86,0.12,0.169);
    timber.box(0xe3bc83,2.55,1.245,-2.68,2.19,0.057,0.23);
    steel.box(blue,3.57,1.29,-2.23,0.23,0.24,0.25);
    steel.rod(rust,[3.57,1.24,-2.13],[3.57,1.24,-1.96],0.039,9);
    for(let i=0;i<5;i++)timber.rim(0xb99862,3.96,0.177+i*0.02,1.39,0.12+i*0.031,0.026,22);
    const tail=[];for(let i=0;i<=12;i++)tail.push([3.98+i*0.071,0.174,1.67+0.12*Math.sin(i*TAU/12)]);timber.pipe(0xb99862,0.021,tail,16);
}

export function buildSlipwayScene({density='ultra',isPreview=false}={}) {
    const ultra=!isPreview&&density==='ultra',root=new THREE.Group();root.name='scene_hakoniwa_slipway';
    const [b,flush]=layers(root,'slipway',{stone:{roughness:0.97},timber:{roughness:0.78},steel:{metalness:0.44,roughness:0.54},paint:{roughness:0.52},water:{roughness:0.28,metalness:0.24}});
    ways(b,ultra);buildHull(b,ultra);equipment(b,ultra);
    for(const x of [2.42,4.12])b.steel.box(0x296465,x,0.65,1.85,0.075,1.07,0.08);
    b.timber.soft(0x714c36,3.27,0.89,1.85,1.99,0.59,0.106,0.065);
    // An enamel tide gauge is keyed to the wet stone course and the low basin.
    b.paint.box(0x2e514f,-3.6,0.51,2.26,0.25,1.57,0.09);
    for(let i=0;i<20;i++)b.paint.box(i%5?0xeedab4:0xe9a46b,-3.65+(i%5?0:0.025),-0.14+i*0.069,2.313,i%5?0.07:0.13,0.014,0.008);
    flush();oakSurface(root.getObjectByName('slipway_timber'),ultra);lighting(root,isPreview,false);
    const label=plaque(root,{position:[3.27,0.89,1.909],width:1.91,height:0.51,name:'slipway_yard_card',legend:'退潮修船所',sub:'SLIP No. 03   /   TIDAL WORKS',dark:'#214f50',light:'#ffdf9e'});
    // Tide marker floats vertically on a fixed staff; absolute time allows a clean rewind.
    const bob=new THREE.Mesh(new THREE.SphereGeometry(0.14,12,8),new THREE.MeshStandardMaterial({color:0xcf613c,roughness:0.45}));
    bob.name='slipway_float';bob.position.set(-3.55,-0.005,2.88);bob.scale.set(0.9,1.32,0.9);bob.userData.noMerge=true;root.add(bob);
    const sky=0xc1d7cf;
    return {id:'slipway',root,isLight:true,bgColor:sky,fog:new THREE.Fog(sky,24,53),envMood:'day',exposure:0.94,defaultOutline:false,
        framingAspect:1.44,fov:30,orbitDist:20.5,orbitHeight:8.52,initialOrbitAngle:1.21,
        postFx:{aoStrength:0.81,aoRadius:0.29,aoBias:0.014,bloomStrength:0.045,vignette:0.14,saturation:1.04},
        shots:[{pos:[6.55,8.4,16.1],target:[0,1.87,-0.22]}, {pos:[3.16,3.12,6.32],target:[-0.89,1.8,-0.43],macro:true},
            {pos:[-6.64,4.98,4.02],target:[-1.38,3.12,-1.18],macro:true},{pos:[7.26,2.72,5.28],target:[2.33,1.54,-0.32],macro:true}],
        ...lifecycle(root,isPreview,t=>{bob.position.y=-0.005+0.035*Math.sin(t*0.85);bob.rotation.z=0.05*Math.sin(t*0.61);},label)};
}
