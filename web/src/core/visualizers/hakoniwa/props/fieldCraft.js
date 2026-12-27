/* Geometry for site-built timber, sheet-metal gores and strata, in metres.
 * Face colours are baked; no draw call per plate, fastener or blade of grass. */
import { THREE } from '../threeRef.js';
import { translatePhrase } from '../../../i18n.js';
import { MartBatch } from './nightmartFixtures.js';
import { disposeObject3D } from '../engine.js';

export const TAU = 2 * Math.PI;
export const mix = (a, b, t) => a + (b - a) * t;
export const noise = i => { const n = Math.sin(i * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };

export class FieldBatch extends MartBatch {
    face(color, ...pts) {
        const ids = pts.map(([x,y,z]) => this.vertex({ x,y,z }, color));
        for (let j = 1; j < ids.length - 1; j++) this.indices.push(ids[0], ids[j], ids[j+1]);
    }
    beam(color, a, b, w, h = w) {
        const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), delta = end.clone().sub(start);
        // Side vector stays horizontal even where a hull strake runs up to the stem.
        const side = new THREE.Vector3(delta.z, 0, -delta.x);
        if (side.lengthSq() < 1e-10) side.set(1,0,0);
        side.normalize();
        const top = delta.normalize().cross(side).normalize();
        const section = p => [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j]) =>
            p.clone().addScaledVector(side,i*w/2).addScaledVector(top,j*h/2).toArray());
        const A = section(start), B = section(end);
        for (let i=0;i<4;i++) { const j=(i+1)%4; this.face(color,A[i],A[j],B[j],B[i]); }
        this.face(color,...A); this.face(color,...B);
    }
}

export function layers(root, prefix, specs) {
    const b = Object.fromEntries(Object.keys(specs).map(k=>[k,new FieldBatch()]));
    return [b, () => {
        for (const [key, options] of Object.entries(specs)) {
            if (!b[key].indices.length) continue;
            const mesh=b[key].mesh(prefix+'_'+key,{ side:THREE.DoubleSide, ...options });
            mesh.castShadow=!options.transparent;
            root.add(mesh);
        }
    }];
}

export function lighting(root, isPreview, night) {
    const sun = new THREE.DirectionalLight(night ? 0xe3e6ff : 0xffe1ba, night ? 1.9 : 2.12);
    sun.position.set(-7,12,9); sun.castShadow=!isPreview;
    Object.assign(sun.shadow.camera,{left:-9,right:9,top:9,bottom:-9,near:1,far:40});
    sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias=-0.0004; sun.shadow.normalBias=0.019;
    const rim=new THREE.DirectionalLight(night?0xffbb85:0xe5fbff,night?0.99:0.56);
    rim.position.set(6,7,-8);
    root.add(sun,rim,new THREE.HemisphereLight(night?0xcad9ff:0xfff4de,night?0x555475:0x8ca99e,night?0.84:1.04));
}

// A sign printed on the object, not DOM text fixed to the viewport. When metadata
// is disabled the original workshop legend replaces the title.
export function plaque(root,{ position, width, height, name, legend, sub, dark, light, rotate=0 }) {
    if (!globalThis.document?.createElement) return ()=>{};
    const canvas=document.createElement('canvas'); canvas.width=768; canvas.height=192;
    const ctx=canvas.getContext('2d'); if (!ctx?.fillText) return ()=>{};
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const mat=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),mat); mesh.name=name;
    mesh.position.fromArray(position);mesh.rotation.y=rotate;mesh.userData.noMerge=mesh.userData.noOutline=true;root.add(mesh);
    let previous;
    const write=(meta={})=>{
        const title=meta.diegeticEnabled && meta.title ? String(meta.title).slice(0,60) : translatePhrase(legend);
        if (title===previous) return;
        previous=title;ctx.fillStyle=dark;ctx.fillRect(0,0,768,192);
        ctx.strokeStyle=light;ctx.lineWidth=3;ctx.strokeRect(10,10,748,172);
        ctx.fillStyle=light;ctx.font='bold 34px monospace';ctx.fillText(sub,31,60,700);
        ctx.font='600 70px "Microsoft YaHei", sans-serif';ctx.fillText(title,26,146,705);
        texture.needsUpdate=true;
    }; write();return write;
}

export function lifecycle(root, isPreview, animate, label) {
    const motion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let dead=false;
    return {
        update(frame={}) { if(!dead) animate(isPreview || frame.reducedMotion || motion?.matches || !Number.isFinite(frame.time) ? 0 : Math.max(0,frame.time)); },
        updateDiegetic(meta) { if(!dead) label(meta); },
        dispose() { if(dead)return; dead=true;disposeObject3D(root);root.clear(); },
    };
}
