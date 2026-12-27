/* Repair the fixtures themselves: the window gets a fitted, ribbed half-sash
 * and a sill; the bain-marie a bent glass sneeze guard captured in bronze
 * cheeks. All dimensions refer to the existing counter, not to the camera. */
const bronze=0x977555, walnut=0x805537, moss=0x4d7367, ivory=0xe9dab8;

function surface(batch,tint,...points) {
    const ids=points.map(([x,y,z])=>batch.vertex({x,y,z},tint));
    batch.quad(...ids);
}
export function windowJoinery({wood,steel,enamel,glass},ultra) {
    const x=-3.415;
    for(const [a,b] of [[-1.808,-1.014],[-0.947,0.716],[0.791,1.685]]){
        const z=(a+b)/2,w=b-a,top=1.247;
        // Reclaimed reeded plate held by glazing beads. Preserve uninterrupted
        // clear night glass above the half-sash and the open sill in front.
        enamel.box(0x71908a,x-0.012,1.084,z,0.017,0.286,w);
        const n=Math.floor(w/(ultra?0.051:0.068));
        for(let i=0;i<n;i++){
            const z0=a+w*i/n,z1=a+w*(i+1)/n;
            for(const [f,g,shift,next,tint] of [[0,0.4,0.004,0.013,0x829b94],[0.4,0.68,0.013,0.013,0x9caba0],[0.68,1,0.013,0.004,0x637f77]]){
                const p=z0+(z1-z0)*f,q=z0+(z1-z0)*g;
                surface(enamel,tint,[x+shift,0.954,p],[x+shift,top-0.02,p],[x+next,top-0.02,q],[x+next,0.954,q]);
            }
        }
        wood.soft(walnut,x+0.008,top,z,0.093,0.055,w+0.03,0.016,2);
        steel.box(bronze,x+0.057,top+0.009,z,0.009,0.01,w);
        for(const edge of [a,b])wood.box(walnut,x+0.01,1.101,edge,0.068,0.301,0.024);
    }
    // 木纹和投影合并在 nightmartLight，桌沿只保留实木收边。
    for(const [dx,y,w,h,c] of [[0,0.932,0.032,0.017,ivory],[0.012,0.916,0.025,0.013,walnut],[0.014,0.901,0.022,0.013,bronze],[0.001,0.886,0.02,0.01,walnut]]){
        wood.box(c,-2.807+dx,y,-0.047,w,h,3.455);
    }
    for(const z of [-1.33,0.86]){
        steel.rod(bronze,[x+0.064,1.258,z],[x+0.064,1.296,z],0.015,8);
        enamel.box(moss,x+0.064,1.295,z,0.033,0.017,0.127);
    }
    // Two operating glass latches, bedded into the fixed mullion.
    for (const z of [-0.977,0.75]){
        steel.box(bronze,-3.414,1.51,z,0.054,0.119,0.067);
        steel.rod(0xbca483,[-3.403,1.512,z],[-3.367,1.512,z],0.019,9);
        enamel.box(0x3e504c,-3.364,1.475,z-0.006,0.023,0.082,0.023);
    }
    // The broad cabinet glass remains a single transparency batch.
    glass.box(0xadd2c9,-3.39,1.096,-0.086,0.003,0.255,1.604);
}

export function foldedGuard({steel,glass,enamel},ultra) {
    const x=2.479, half=0.599;
    // Single bent sheet: a horizontal ledge folds into a short sloping visor.
    // Below 1.48 m the counter is open, so the broth and the price strip read.
    const edge=[[-0.496,1.633],[-0.24,1.633],[-0.19,1.624],[-0.153,1.596],[-0.082,1.493]];
    for(let i=0;i<edge.length-1;i++){
        const [z,y]=edge[i],[zz,yy]=edge[i+1];
        surface(glass,0xc6e8dc,[x-half,y,z],[x+half,y,z],[x+half,yy,zz],[x-half,yy,zz]);
    }
    for(const d of [-1,1]){
        const px=x+d*half;
        steel.pipe(bronze,0.012,edge.map(([z,y])=>[px,y,z]),10);
        steel.rod(0xc2b5a0,[px,1.49,-0.082],[px,1.268,0.032],0.009,8);
        steel.rod(0xaa8a62,[px,1.268,0.032],[px,1.201,0.032],0.014,8);
        enamel.box(0x77452e,px,1.213,0.035,0.039,0.027,0.057);
        if(ultra)steel.rod(0xd1c9ae,[px,1.531,-0.111],[px+d*0.017,1.531,-0.111],0.016,8);
    }
    steel.rod(0xb3c1ad,[x-half,1.493,-0.082],[x+half,1.493,-0.082],0.006,8);
}

// A retractable fabric awning on the existing side window. The cloth is
// stitched round a real roller and two folding elbows carry its leading bar.
export function windowAwning({steel,wood,enamel}, ultra) {
    const front=-4.31, back=-3.65, z0=-1.82, length=3.84, n=24;
    steel.rod(0x515c56,[back,2.97,z0-0.04],[back,2.97,z0+length+0.04],0.083,14);
    const left=(u)=>back+(front-back)*u, roof=u=>2.97-0.38*u-0.055*Math.sin(u*Math.PI);
    for(let i=0;i<n;i++){
        const a=z0+length*i/n,b=z0+length*(i+1)/n, shade=i%4===0?0xd4c39e:i%4===1?0x789385:0x52786b;
        for(let j=0;j<4;j++){
            const u=j/4,v=(j+1)/4;
            const tl=[left(u),roof(u),a],tr=[left(u),roof(u),b],br=[left(v),roof(v),b],bl=[left(v),roof(v),a];
            surface(wood,shade,tl,bl,br,tr);
            surface(wood,i%4===0?0xbead8f:0x547268,[tl[0],tl[1]-0.009,tl[2]],[tr[0],tr[1]-0.009,tr[2]],[br[0],br[1]-0.009,br[2]],[bl[0],bl[1]-0.009,bl[2]]);
        }
        for(let j=0;j<4;j++){
            const v=j/4,w=(j+1)/4, zz=q=>a+(b-a)*q, bottom=q=>2.454-0.041*Math.sin(q*Math.PI);
            surface(wood,shade,[front,roof(1),zz(v)],[front,bottom(v),zz(v)],[front,bottom(w),zz(w)],[front,roof(1),zz(w)]);
        }
    }
    steel.rod(0xa8a595,[front+0.021,2.568,z0-0.028],[front+0.021,2.568,z0+length+0.028],0.021,8);
    for(const z of [z0+0.16,z0+length-0.16]){
        enamel.box(0x60695f,back+0.024,2.765,z,0.094,0.272,0.116);
        steel.rod(0xc1b39b,[back,2.713,z],[back-0.244,2.529,z+0.14],0.021);
        steel.rod(0xc1b39b,[back-0.244,2.529,z+0.14],[front,2.565,z],0.018);
        if(ultra)steel.rod(0x8b806d,[back-0.244,2.529,z+0.117],[back-0.244,2.529,z+0.172],0.034,8);
    }
}

// Tilt the customer's display as a complete cast assembly about its rear pin,
// including its printed screen. The stand, receipt printer and keypad do not move.
export function tiltDisplay(buckets, inlay, build) {
    const parts=[buckets.enamel,buckets.steel,buckets.lights,inlay];
    const start=parts.map(b=>b.positions.length);
    build();
    const theta=-0.23, c=Math.cos(theta), s=Math.sin(theta);
    parts.forEach((b,n)=>{
        for(let i=start[n];i<b.positions.length;i+=3){
            const y=b.positions[i+1]-1.314,z=b.positions[i+2]+0.206;
            b.positions[i+1]=1.314+y*c-z*s;b.positions[i+2]=-0.206+y*s+z*c;
        }
    });
}
