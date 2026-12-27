/* A carvel-built fishing boat, still in its shores. Stations share one loft:
 * frames, skin, copper fastenings and the open sheer all meet on the same hull. */
import { mix } from './fieldCraft.js';

const boards=[0xd49c62,0xb57f48,0xcb9157,0xc4874b,0xe0ad74];
export function hullPoint(u,v,side=1) {
    const mid=Math.pow(Math.max(0,1-Math.pow(Math.abs(u),2.75)),0.67);
    const breadth=(1.08-0.12*u)*mid + 0.038;
    return [4.1*u,0.92+0.59*u*u + (1.58+0.25*u*u+0.17*u)*v, -0.48+side*breadth*Math.pow(v,0.55)*(1+0.18*Math.sin(v*Math.PI))];
}

export function buildHull({timber,steel,paint},ultra) {
    const stations=ultra?26:20, bands=10;
    for (let k=0;k<stations;k++) {
        const u=-1+2*k/stations,v=-1+2*(k+1)/stations;
        for (const side of [-1,1]) {
            for(let j=0;j<bands;j++) {
                // Forward-facing side under repair: a stepped scarf, not a rectangular hole.
                if(side===1 && j>2 && k<stations*(0.67-(j%3)*0.045) && k>stations*(0.05+(j%2)*0.045)) continue;
                const bottom=(j+0.023)/bands,top=(j+0.974)/bands;
                const p=hullPoint(u,bottom,side),q=hullPoint(v,bottom,side),r=hullPoint(v,top,side),s=hullPoint(u,top,side);
                const tint=j===8?0x275f65:j===9?0x558885:j===0?0x763c33:boards[(j+Math.floor(k/6))%boards.length];
                timber.face(tint,p,q,r,s);
                if(ultra && k%2===0 && j%2===1) {
                    const [x,y,z]=hullPoint(u+0.015,(j+0.68)/bands,side);
                    const ring=[];
                    for(let a=0;a<6;a++)ring.push([x+0.012*Math.cos(a*Math.PI/3),y+0.012*Math.sin(a*Math.PI/3),z+side*0.009]);
                    steel.face(0x765944,...ring);
                }
            }
            const a=hullPoint(u,1,side),b=hullPoint(v,1,side);
            timber.beam(0xefbc82,a,b,0.115,0.095);
            timber.beam(0x5f4435,hullPoint(u,0.045,side),hullPoint(v,0.045,side),0.12,0.12);
        }
    }
    for(let i=0;i<15;i++) {
        const u=-0.92+i*1.84/14;
        for (const side of [-1,1]) for(let j=0;j<8;j++) {
            const inset=v=>{ const p=hullPoint(u,v,side);p[2]=mix(-0.48,p[2],0.965);return p; };
            timber.beam(i%3?0xb27847:0xc69057,inset(j/8),inset((j+1)/8),0.105,0.102);
        }
        if(i%3===0 || i===14) timber.beam(0x916441,hullPoint(u,0.85,-1),hullPoint(u,0.85,1),0.11,0.095);
    }
    for (const d of [-1,1]) timber.beam(0x84522f,hullPoint(d,0),hullPoint(d,1),0.16,0.18);
    for(const x of [-2.9,-1.46,0,1.48,2.92]) {
        const base=0.46;const py=hullPoint(x/4.1,0)[1]-0.09;
        timber.box(0x845833,x,(base+py)/2,-0.48,0.5,py-base,0.78);
        timber.box(0x543e31,x,base,-0.48,0.92,0.18,2.89);
        for (const side of [-1,1]) {
            const upper=hullPoint(x/4.1,0.37,side), foot=[x+0.27,base,-0.48+side*1.26];
            upper[1]-=0.06;timber.beam(0xa7784a,foot,upper,0.15,0.17);
            paint.box(0xc79453,foot[0],0.56,foot[2],0.34,0.08,0.29);
        }
    }
}
