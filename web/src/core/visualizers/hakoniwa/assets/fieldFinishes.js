/* Workshop finishes are original, repeatable local canvas prints; the palette
 * still comes from vertex colour. Planar metre-based UVs are stable on seek. */
import { THREE } from '../threeRef.js';
import { makeSurface } from './nightmartPrint.js';
import { noise } from '../props/fieldCraft.js';

export function oakSurface(mesh,ultra) {
    if (!mesh) return;
    const map=makeSurface(ultra?768:384,256,(ctx,w,h)=>{
        ctx.scale(w/768,h/256);ctx.fillStyle='#d9ccc0';ctx.fillRect(0,0,768,256);
        for(let k=0;k<330;k++){
            const y=noise(k+8)*258, x=noise(k+631)*768, length=45+noise(k+459)*365;
            ctx.strokeStyle=k%4?'rgba(94,65,43,0.19)':'rgba(252,235,203,0.57)';
            ctx.lineWidth=0.45+1.45*noise(k+1102);ctx.beginPath();
            for(let j=0;j<=22;j++){
                const t=j/22,yy=y+2.6*Math.sin(x*0.019+t*2+0.009*y)+2.2*Math.sin(t*5.7+0.018*y);
                if(!j)ctx.moveTo(x,yy);else ctx.lineTo(x+length*t,yy);
            }ctx.stroke();
        }
        for(const [x,y,r] of [[168,79,9],[595,193,7]]) for(let i=0;i<5;i++){
            ctx.strokeStyle='rgba(110,72,44,'+(0.29-i*0.034)+')';ctx.lineWidth=1.4;
            ctx.beginPath();ctx.ellipse(x,y,4.4*(r+i*2),1.2+i*1.32,-0.007,0,Math.PI*2);ctx.stroke();
        }
    });
    if(!map)return;
    map.wrapS=map.wrapT=THREE.RepeatWrapping;map.anisotropy=4;
    const pos=mesh.geometry.getAttribute('position'), uv=[];
    for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
        uv.push(x*0.54+0.038*y,(0.81*y+0.48*z)*2.1);
    }
    mesh.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    mesh.material.map=map;mesh.material.needsUpdate=true;
}

export function skyChart(root) {
    const map=makeSurface(512,512,(c,w,h)=>{
        c.fillStyle='#192d41';c.fillRect(0,0,w,h);
        c.save();c.translate(256,256);
        // Print the graduated hour ring and grid on the same sheet as the stars.
        c.strokeStyle='#496779';c.lineWidth=1.4;
        for(let i=1;i<=5;i++){c.beginPath();c.arc(0,0,i*43,0,2*Math.PI);c.stroke();}
        c.save();
        c.font='bold 15px monospace';c.textAlign='center';c.fillStyle='#efca8b';
        for(let i=0;i<24;i++){
            c.beginPath();c.moveTo(0,-43);c.lineTo(0,-215);c.stroke();
            c.fillText(String(i).padStart(2,'0'),0,-228);
            c.rotate(Math.PI/12);
        }
        c.restore();
        c.setLineDash([5,4]);c.strokeStyle='#a78759';
        c.beginPath();c.ellipse(0,0,203,91,-.6,0,2*Math.PI);c.stroke();c.setLineDash([]);
        c.strokeStyle='#c09962';c.lineWidth=2;
        for(const r of [212,244]){c.beginPath();c.arc(0,0,r,0,2*Math.PI);c.stroke();}
        for(let i=0;i<120;i++){
            const a=i*Math.PI/60,cs=Math.cos(a),sn=Math.sin(a);
            c.beginPath();c.moveTo(213*cs,213*sn);const r=i%5?218:224;c.lineTo(r*cs,r*sn);c.stroke();
        }
        for(let i=0;i<90;i++){
            const a=noise(i+211)*Math.PI*2,r=Math.sqrt(noise(i+514))*204;
            c.fillStyle=i%6?'#a3c8d0':'#ffce87';c.beginPath();c.arc(r*Math.cos(a),r*Math.sin(a),i%7?1.6:3.7,0,2*Math.PI);c.fill();
        }
        c.strokeStyle='#d7ab70';c.lineWidth=2.5;
        for(const path of [[[-126,-49],[-99,-6],[-54,1],[-16,55],[1,107]],[[9,-132],[38,-87],[65,-96],[94,-53],[128,-32]],[[56,63],[76,33],[109,25],[136,41],[140,80],[101,94]]]){
            c.beginPath();path.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();c.fillStyle='#ffe3a6';
            for(const [x,y] of path){c.beginPath();c.arc(x,y,4.4,0,2*Math.PI);c.fill();}
        }
        c.restore(); c.fillStyle='#e6c59b';c.font='bold 18px monospace';c.fillText('27 /  MERIDIAN',12,30);
    });
    if(!map)return;
    const face=new THREE.Mesh(new THREE.PlaneGeometry(1.04,1.04),new THREE.MeshBasicMaterial({map}));
    face.name='observatory_star_atlas';face.position.set(-0.86,2.31,-1.65);face.rotation.x=-0.10;
    face.userData.noMerge=face.userData.noOutline=true;root.add(face);
}
