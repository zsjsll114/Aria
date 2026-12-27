// 走马影 · 鱼戏莲间、断桥相会、踏雪寻梅。关节坐标相对所属皮片。
// Expand the knife patterns once, and scope all paint references at the SVG boundary.
const ink = '#1a0d09';
const gilt = '#ffc968';
const repeat = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const num = x => Math.round(x * 100) / 100;
const pt = (x,y) => num(x)+' '+num(y);
const paint = c => c.startsWith('#') || c === 'none' ? c : 'url(#@'+c+')';
const path = (d, c, s=ink, w=1) => `<path fill="${paint(c)}" stroke="${paint(s)}" stroke-width="${w}" fill-rule="evenodd" d="${d}"/>`;
const line = (d, s=ink, w=.8) => path(d,'none',s,w);
const dot = (x,y,r,c=gilt,s=ink,w=.7) => `<circle cx="${num(x)}" cy="${num(y)}" r="${r}" fill="${paint(c)}" stroke="${paint(s)}" stroke-width="${w}"/>`;
const at = (x,y,art,a=0,s=1,h=s) => `<g transform="translate(${pt(x,y)}) rotate(${num(a)}) scale(${pt(s,h)})">${art}</g>`;
const mirror = art => art + at(0,0,art,0,-1,1);
const hide = art => `<g class="sp-hide-layer">${art}</g>`;
const glow = art => `<g class="sp-glow-layer">${art}</g>`;
const sway = (x,y,amp,freq,phase,art) => `<g data-anim="sway" data-pivot="${pt(x,y)}" data-amp="${amp}" data-freq="${freq}" data-phase="${phase}">${art}</g>`;
const bob = (x,y,f,p,art) => `<g data-anim="bob" data-amp-x="${x}" data-amp-y="${y}" data-freq="${f}" data-phase="${p}">${art}</g>`;
const mask = (id,cuts) => `<mask id="@${id}"><rect x="-1500" y="-900" width="3000" height="1800" fill="white"/>${cuts}</mask>`;
const pierce = (id,art) => `<g mask="url(#@${id})">${art}</g>`;
const dyes = {
  red:['#ef5322','#be2c1e','#8c1812','#570e18'],
  rose:['#ff9962','#cf3741','#98142c','#680f28'],
  gold:['#ffe08a','#dd9a2c','#9f5c18','#673811'],
  jade:['#59b87d','#22785a','#104634','#093638'],
  teal:['#65c8ae','#298882','#124854','#122c40'],
  blue:['#4a91ae','#23587c','#122f4a','#101835'],
  wood:['#8b4831','#57251c','#3b1e16','#1c0e0a'],
  slate:['#637587','#344154','#19263b','#0d1729']
};
const grad = (id,colors) => `<linearGradient id="@${id}" x2="30%" y2="100%">${colors.map((c,i)=>`<stop offset="${num(i/(colors.length-1))}" stop-color="${c}" stop-opacity=".93"/>`).join('')}</linearGradient>`;
const defs = Object.entries(dyes).map(([id,c])=>grad(id,c)).join('')+`
<linearGradient id="@bamboo" x2="0" y2="1"><stop stop-color="#3b1e16" stop-opacity=".7"/><stop offset="1" stop-color="#723c17" stop-opacity=".14"/></linearGradient>
<radialGradient id="@light"><stop stop-color="#fffde2"/><stop offset=".4" stop-color="#ffdf78" stop-opacity=".86"/><stop offset="1" stop-color="#ff962b" stop-opacity="0"/></radialGradient>`;
const scene = (id,art,extra='') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 600" width="1200" height="600"><defs>${defs}${extra}</defs><g stroke-linejoin="round" stroke-linecap="round">${art}</g></svg>`.replaceAll('@',id+'-');
const pin = (x,y) => dot(x,y,2.3,'gold') + dot(x-.3,y-.35,.85,'#ffe49a',ink,.45);
const rod = (x,y,dx,end) => line(`M${pt(x,y)}L${pt(x+dx,end)}`,'bamboo',1.1);

// Six lancets with a pierced heart. Combine into one even-odd die for repeated rows.
function flower(x,y,r,n=6) {
  const polar = (i,k) => pt(x+r*k*Math.sin(i*2*Math.PI/n), y-r*k*Math.cos(i*2*Math.PI/n));
  return repeat(n,i=>`M${polar(i,.19)}Q${polar(i-.55,.64)} ${polar(i,1)}Q${polar(i+.55,.64)} ${polar(i,.19)}Z`) + `M${pt(x-r*.115,y)}a${pt(.115*r,.115*r)} 0 1 0 ${pt(.23*r,0)}a${pt(.115*r,.115*r)} 0 1 0 ${pt(-.23*r,0)}Z`;
}
const lace = (x,y,r) => path(flower(x,y,r),'#000','none');
const star = (x,y,r) => path(flower(x,y,r),gilt,'none');
const bead = (x,y) => dot(x,y,1.45,'#ffe3a5',ink,.55);

// 阳刻通天鼻。The open cheek has no white backing.
function profile(scholar) {
  const face = path('M-9 6Q-7 -11 7 -10Q16 -10 16 -2L20 5L16.6 5.8L17.5 8L16 9L16.8 10Q16 15 13 14L7 13L5 22L-9 17L-5 9Z M-1 2Q3 -12 13 -5L18 4L14 5L14 10Q14 14 9 12L4 10L2 14L-3 9Z','gold',ink,.85)
    + path('M0 -1Q8 -7 14 -2Q10 -4 0 -1M1 0Q7 3 14 0Q10 6 1 0',ink,'none')
    + dot(10,1.7,1.2,ink,'none')+dot(10.3,1.2,.4,'#fff2c9','none') + path('M12 7Q15 6 17.6 7.6Q16 10 12 7','#bc1119','none')
    + path('M-5 4Q-1 -8 16 -6Q14 -16 0 -17Q-20 -16 -15 1L-9 16L-4 8Q-11 0 -5 4Z','wood')
    + line('M-13 1Q-7 -14 9 -10M-10 0Q-6 -9 3 -9','#d49346',.7);
  if (scholar) return face + path('M-16 -5L-18 -21Q-1 -30 13 -19L15 -8Q-1 -12 -16 -5Z M-13 -10Q-8 -17 3 -14Q-7 -13 -13 -10','blue')
    + path('M-14 -12C-30 -32 -37 -11 -52 -13Q-37 -3 -16 -8ZM-22 -12Q-33 -17 -44 -12Q-33 -10 -22 -12','blue')
    + line('M-17 -17Q-1 -24 12 -16M-14 -6Q0 -14 14 -9',gilt)
    + path('M-14 -7C-38 2 -18 24 -45 26C-21 30 -27 4 -11 -1','teal') + star(3,-16,5) + pin(-12,-9);
  const plume = path('M-9 -12C-22 -48 -62 -46 -76 -11C-60 -40 -31 -44 -14 -10Z M-30 -32Q-43 -40 -55 -32Q-42 -35 -30 -32','gold',ink,.75)
    + repeat(9,i=>at(-44-3.2*i,-37+.27*i*i,path('M0 0Q-4 -10 -7 -6Q-7 -2 0 0','jade',ink,.55),-i*6));
  return face + plume + at(0,-2,plume,23,.81)
    + path('M-18 4Q-27 -2 -19 -9L-25 -18L-14 -15L-17 -27L-7 -21L-4 -32L2 -22L9 -26L8 -17Q18 -18 19 -8Q-3 -12 -18 4Z'+flower(-5,-17,6)+flower(-15,-8,4)+flower(7,-13,4),'jade')
    + line('M-21 -12Q-8 -6 2 -21Q6 -9 16 -10',gilt)
    + repeat(7,i=>bead(-14+i*5,-1-i*2.9+.22*i*i))
    + [[-24,-18],[-17,-27],[-4,-32],[9,-26],[18,-12],[-12,-13]].map(([x,y])=>dot(x,y,2.55,'red')+dot(x-.5,y-.7,.85,gilt,'none')).join('')
    + repeat(3,i=>line(`M${-17+3*i} 0v${17+4*i}`,gilt)+repeat(5,j=>bead(-17+i*3,3+j*(3.4+i)))+dot(-17+3*i,19+4*i,1.9,'red'))
    + dot(-3,6,2,'gold') + bead(-3,10);
}

const silk = path('M-14 -40C-90 -52 -34 44 -97 33C-64 64 -54 16 -44 14C-78 68 -39 77 -87 92C-26 94 -45 31 -28 23Q-5 2 -16 -22Z M-31 -27C-69 -35 -48 38 -82 39C-54 48 -52 -24 -31 -27M-27 8C-56 26 -39 75 -69 86C-42 82 -46 28 -27 8','jade')
  + line('M-20 -36C-72 -50 -42 40 -90 36M-34 12C-60 42 -37 74 -77 89',gilt)
  + path('M-16 -34C-74 -13 -9 39 -76 55Q-43 61 -33 34C-37 65 -56 64 -63 77Q-8 70 -15 2Z M-24 -22C-48 -3 -6 49 -60 68C-12 57 -41 -4 -24 -22','teal');

// Skirt blades radiate from the girdle. Each carries its own run of openwork.
function skirt(scholar,winter) {
  const main = scholar?'blue':'red';
  const train = winter ? pierce('clouds',path('M-14 -39C-73 -23 -43 43 -105 79Q-79 98 -31 94L-1 7Z','red'))
    + line('M-101 79Q-75 91 -29 88M-95 76Q-69 87 -39 84M-90 71C-39 42 -68 -3 -22 -31M-76 62Q-51 42 -49 20',gilt)
    + repeat(7,i=>at(-93+9*i,76+2*i-.14*i*i,line('M0 0c-3 -5 7 -8 5 -3q-2 3 -3 0',gilt))) : '';
  return train + path('M-18 88L-20 98L8 98Q18 95 13 91L4 92L-5 85M6 92L8 100L36 100Q45 97 41 92Q32 97 23 87','wood')
    + repeat(7,i=>{
      const x = i-3;
      const color = i===4?(scholar?'teal':'jade'):i%2?main:(scholar?'slate':'rose');
      return at(x*3.6,0,path('M-2.6 0L-7.7 90Q0 94 7.7 90L2.6 0Z M0 9Q-4 15 0 27Q4 15 0 9M0 46Q-5 54 0 61Q5 54 0 46'+flower(0,36,4.6)+flower(0,71,6),color,ink,.7)
        + line('M-2 6L-6 87M2 6L6 85M-7 81Q0 85 7 81M-7 87Q0 91 7 87',gilt)
        + path('M-7 83L0 86L7 83L0 89Z','gold',ink,.6),-x*5.55,1,1-.005*x*x);
    });
}

function robeCuts(){
  return mask('clouds',repeat(4,j=>repeat(j+1,i=>lace(-30-13*i-j*4,12+19*j,7.5)))+lace(-26,-8,8))+mask('bodice',lace(-5,-22,7)+lace(8,-17,5)+lace(-10,-10,5))
    +mask('sleeve',lace(6,0,6)+lace(17,6,6)+lace(29,6,6)+lace(10,17,6)+lace(21,23,7)+lace(35,18,6)+lace(26,36,5)
      +path('M6 26Q-7 45 -24 48Q-6 48 6 26M20 33Q9 47 -8 54Q13 51 20 33','#000','none'));
}

// 腰轴 (0,0), 鞋底 y=100. Flip the entire rig for stage right.
function actor(role,end,prop) {
  const scholar = role==='scholar', winter = role==='winter';
  const c=scholar?'blue':'red';
  const head=sway(2,-50,scholar?4:2.2,1.2,.5,at(2,-66,profile(scholar),scholar?8:-9));
  const coat=pierce('bodice',path('M-9 -51Q-31 -46 -21 -26L-14 1L13 2Q13 -10 21 -23Q27 -33 8 -48Z',c))
    +path('M-16 -3Q0 2 14 -3L14 4Q0 9 -16 4Z','gold') + repeat(5,i=>dot(-12+6*i,1.4,1.55,'jade'))
    +path('M-10 -51Q-17 -51 -25 -42Q-29 -34 -18 -35Q-16 -26 -6 -33Q-2 -23 7 -32Q16 -26 17 -36Q32 -35 9 -48L3 -39Z'+flower(-14,-40,4)+flower(2,-34,3.4),'gold')
    +pin(0,-49)+pin(-12,1);
  const apron=path('M-3 3L11 3L20 57L12 67L2 59Z M6 9L10 24L6 30L3 24Z'+flower(10,43,6)+flower(12,55,4),scholar?'teal':'jade',ink,.8)
    +line('M-1 6L4 57L12 64L18 57L10 6',gilt)+pin(4,4);
  const arm = pierce('sleeve',path('M-7 -4Q-2 -14 11 -8L43 -3C49 35 18 69 -35 56Q-29 53 -42 48C-2 42 -11 13 -7 -4Z',c))
    + line('M-32 52Q32 66 41 2M-6 -4Q-1 -12 10 -6L32 0M-23 50Q30 60 39 8',gilt)
    + path('M28 -4Q55 -9 63 -25L72 -14Q59 7 32 13Z M41 2Q51 -4 59 -12Q55 -2 41 2','jade')
    + path('M57 -19L66 -27Q78 -21 75 -12L67 -8Z'+flower(67,-18,4),'gold')
    + path('M69 -23L74 -29Q85 -36 82 -30L77 -26Q90 -27 80 -20L74 -19Z','gold')
    +line('M-6 0Q6 -12 20 -3M3 35Q-9 50 -25 49M0 34Q10 46 19 35Q24 29 29 30M0 29Q6 19 1 13Q-5 5 4 4M4 31Q9 27 14 30',gilt)+star(7,1,6)+star(17,6,5)+star(10,17,6)+star(20.5,23,5)+star(7,32,4)+pin(0,0)+pin(33,4)+pin(76,-24);
  // Keep the lamp outside multiply while using the same shoulder motion.
  const shoulder = art => at(-8,-33,sway(0,0,2.1,1.46,1,art));
  return hide(rod(-4,-44,-65,end)+(scholar?'':silk)+skirt(scholar,winter)+head+coat+apron
    +shoulder(rod(76,-24,27,end+33)+arm))+shoulder(prop);
}

// 提灯随手，灯笼绕提梁独立回摆。
function lantern(){
  return hide(path('M63 -14L108 -48L110 -46L64 -11Z','gold')+pin(77,-24))
    + at(109,-47,sway(0,0,7,1.75,2,
      glow(dot(0,26,36,'light','none')+dot(0,26,12,'#fff8b0','none'))+
      hide(line('M-8 13L0 0L8 13')+mirror(path('M0 11C19 10 20 41 0 41L0 39C14 37 14 15 0 13Z','red')
        +line('M0 13Q14 26 0 39M0 13Q5 26 0 39','#9d4118'))
        +path('M-10 14Q-3 6 0 10Q4 6 10 14ZM-9 38H9L4 43H-4Z','gold')
        +dot(0,44,2,'red')+path('M0 45L3 58L0 56L-3 59Z','red'))));
}

function umbrella(){
  const rib = i=>pt(i*11,19-i*i*.14);
  return hide(path('M75 -5L91 -74H93L77 -5Z','gold')+at(92,-69,
    repeat(12,j=>{
      const i=j-6;
      return path(`M0 0Q${pt(i*7,2)} ${rib(i)} Q${pt(i*11+5.5,25-i*i*.14)} ${rib(i+1)} Q${pt((i+1)*7,2)} 0 0Z`+
        flower(i*9+4.5,14-i*i*.11,2.9,5),j%2?'gold':'rose',ink,.75);
    }) + mirror(line('M0 0Q42 -2 66 14M0 0Q35 0 55 16')+
      repeat(6,i=>line(`M${rib(i+1)}q-3 9 -11 1`,'#98471f')))
    +path('M-7 1L-2 -2L0 -9L3 -2L8 1Z','jade')+pin(0,0),-9)+pin(76,-24));
}

// 曲檐逐层收分。The window grille is open all the way to the light.
function tier(w,h,winter){
  const eave = mirror(path('M0 -22C12 -8 44 2 66 -9L60 -2L65 -3Q53 7 0 6Z'+repeat(8,i=>{
    const x=i*6+2;
    return `M${x} 3q3 -1 3 -3l${-x*.29} ${-10+i}Q${x} -3 ${x} 3Z`;
  }),winter?'slate':'blue',ink,.85)
    +line('M0 -20Q37 3 64 -7M0 5Q45 6 58 0',winter?'#faf3d7':gilt,1.3)
    +line('M57 2v6')+dot(57,9,1.6,'gold')
    + (winter ? path('M0 -25C19 -9 43 -4 65 -10Q35 3 0 -19Z','#fff9e3','#56627a',.8):''));
  const frame = mirror(path('M0 6H44L38 12H0ZM0 36H47L42 41H0Z','wood')
    + repeat(3,i=>path(`M${i*17} 10h3v26h-3ZM${i*17-3} 11h9l-4 6Z`,'wood'))
    + line('M0 17H35M0 28H35M0 31H44M0 35H45M9 12V36M26 12V36M0 23L9 17L17 23L26 17L35 23L26 28L17 23L9 28Z')
    + repeat(7,i=>line(`M${i*7} 29v7`)) + (winter?line('M0 30H45','#fff9e3',1.4):''));
  return at(0,0,(winter?glow(dot(0,23,44,'light','none')+path('M-35 10H35V35H-35Z','#ffe089','none')):'')+hide(frame+eave),0,w/132,h/41);
}
function tower(winter){
  const n=winter?2:5, h=winter?51:26;
  return hide(path('M0 -48L4 -27L15 -17H-15L-4 -27Z','slate')+dot(0,-35,3,'gold')+dot(0,-44,2,'gold'))+
    repeat(n,i=>at(0,h*i,tier(winter?122+i*34:63+i*10,h,winter)))+
    hide(at(0,h*n,mirror(path('M0 0H49V4H57V8H63V12H0Z','slate')+line('M0 4H55M0 8H61',winter?'#eee9d7':gilt)),0,winter?1.17:.86,1));
}

function willow(){
  return path('M-12 -13H218Q180 14 118 20Q66 22 -12 63Z','wood')+
    [225,286,205,264,190,248,141,219,152,112].map((length,j)=>{
      const x=j*20;
      const bend = t=>14*Math.sin(4*t+j*.8)-10*t;
      const pos = t=>pt(bend(t),t*length);
      const stem = 'M'+pos(0)+repeat(22,k=>'L'+pos((k+1)/22));
      const n=Math.floor(length/16);
      return at(x,-3,sway(num(bend(0)),0,3+j%3,.66,j*.53,line(stem,'#42341c',1.15)+
        repeat(n,k=>{
          const t=(k+1)/n;
          return at(bend(t),t*length,path('M0 0C-4 11 10 14 6 32C15 12 6 4 0 0ZM2 5Q9 13 8 23Q12 15 2 5',(k+j)%5?'jade':'gold',ink,.75),
            -8+10*Math.sin(k+j),k%2?1:-1,.66+.22*Math.cos(k+j));
        })));
    }).join('');
}

// Both the gilded rail and the shoes follow the same parabolic deck.
const deck = x=>475+83*(x/520)**2;
function stoneBridge(){
  const rim = (dy,back=false)=>repeat(41,j=>{
    const x=(back?20-j:j-20)*26;
    return (j?'L':'M')+pt(x,deck(x)+dy);
  });
  const arch = 'M-121 607A121 112 0 0 1 121 607Z';
  const diamonds = repeat(2,i=>at((i?1:-1)*238,562,
    path('M-60 0Q-16 -7 0 -33Q16 -7 60 0Q16 7 0 33Q-16 7 -60 0Z M-47 0Q-13 -6 0 -26Q13 -6 47 0Q13 6 0 26Q-13 6 -47 0Z','gold')
    +mirror(line('M0 -26Q34 0 0 26Q-11 10 1 7C10 5 13 17 5 16Q1 16 3 12M47 0Q16 -8 16 0Q16 8 47 0','#5f341a',1.35))));
  const openings=repeat(2,i=>`M${i?238:-238} 536q13 20 47 26q-34 6 -47 26q-13 -20 -47 -26q34 -6 47 -26Z`);
  const stone=path(rim(0)+'V611H-520Z'+arch+openings+repeat(2,j=>repeat(4,i=>flower((j?1:-1)*(326+i*47),547+i*9,12))),'slate')
    + diamonds + line(rim(6),gilt,1.4)+line(rim(11),'#bb8958')
    + path('M-144 607A144 130 0 0 1 144 607H121A121 112 0 0 0 -121 607Z','gold')
    +repeat(27,i=>at(133*Math.cos(Math.PI*i/26),607-121*Math.sin(Math.PI*i/26),path('M-9 -7H9L7 7H-7Z M0 -6L4 0L0 6L-4 0Z','blue',ink,.8),90-i*180/26))
    +mirror(line('M155 591C126 551 175 521 185 542C194 564 157 568 166 547Q172 540 177 550M149 588Q171 567 197 585Q212 596 219 589','#e5b86c',1.25));
  const rail=path(rim(-20)+rim(-17,true).replace('M','L')+'Z','gold')
    +repeat(20,i=>{
      const x=i*52-494;
      return at(x,deck(x),mirror(path('M0 -9L13 -17L26 -9L13 -1ZM4 -9L13 -14L22 -9L13 -4Z','red',ink,.75)+line('M0 -17V0M13 -13V-5')),Math.atan(166*x/520**2)*180/Math.PI);
    })
    +repeat(21,i=>at(i*52-520,deck(i*52-520),path('M-4 1L-2 -21L-5 -24H5L2 -21L4 1Z','red')
      +path('M0 -23Q-6 -24 -6 -31L-3 -29L0 -36L3 -29L6 -31Q6 -24 0 -23Z','gold')+line('M0 -32V-26M0 -20V0',gilt)));
  return at(600,0,rail+stone);
}

function water(c){
  const roll = path('M0 20C24 20 25 -5 50 -4C72 -3 66 18 53 14C44 10 51 2 56 7C50 -7 32 15 28 19Q51 13 80 21V35H0Z M24 24Q36 14 69 23Q40 20 24 24',c,ink,.8)
    +line('M3 23C30 24 30 -2 50 0Q66 1 59 10M0 30Q30 22 54 27T80 28',gilt);
  return at(0,565,repeat(16,i=>at(i*80,0,roll))+at(-37,17,repeat(16,i=>at(i*80,0,roll))));
}

function bridge(){
  const hills=path('M0 454L96 419L131 424L209 393L234 399Q312 367 393 425T568 455Q667 406 763 450L938 473L1039 499L1200 425V600H0Z','wood','none')
    +path('M0 535Q170 495 246 508T480 529L899 522Q1021 477 1083 484L1200 432V600H0Z','blue','none');
  const moon=glow(dot(950,132,34,'light','none')+dot(950,132,25,'#fffac0','#e7ad58'));
  const pair=repeat(2,i=>{
    const x=i?165:-165, scale=.91, y=deck(x)-98*scale;
    return at(600+x,y,actor(i?'dan':'scholar',242,i?lantern():umbrella()),0,i?-scale:scale,scale);
  });
  const lake=path('M0 516Q600 483 1200 515V600H0Z','teal','none')
    +repeat(12,i=>path(`M${490+i*29%100} ${516+i*7}q60 -5 146 0q-66 3 -146 0`,'#fff9c4','none'));
  return scene('bridge',moon+hide(`<g opacity=".23">${hills+lake}</g>`)+`<g opacity=".45">${at(1040,373,tower(false),0,1,.99)}</g>`+
    hide(at(13,12,willow())+at(1187,12,willow(),0,-1,1)+stoneBridge())+pair+hide(water('teal')),robeCuts());
}

// 铁骨寒梅。Each point is both a cut in the twig and a flower socket.
function plum(x,y,r,a){
  const petals = repeat(5,i=>at(0,0,path('M0 0C-14 -6 -5 -16 0 -13C8 -16 11 -5 0 0ZM-2 -4Q-8 -8 -4 -11Q-6 -8 -2 -4M1 -3Q6 -5 5 -10Q8 -7 1 -3',i%2?'rose':'red',ink,.85),i*72));
  return at(x,y,petals+repeat(8,i=>at(0,0,line('M0 0L1 -6',gilt,.65)+dot(1,-6,.85,gilt,'none'),i*45))+dot(0,0,2,'gold'),a,r/14);
}
function twig(nodes){
  const side=nodes.map(([x,y],i)=>pt(x+3-i*.5,y+1)).reverse().join('L');
  return path('M'+nodes.map(([x,y])=>pt(x,y)).join('L')+'L'+side+'Z','wood')
    +nodes.map(([x,y,r],i)=>r?plum(x,y,r,37*i+x):'').join('');
}
function plumTree(winter){
  const trunk=path('M12 579Q86 468 57 421L71 395L67 370Q115 342 124 291L94 253L90 213L112 246L133 256L156 216L159 176L179 152L209 144L170 178L173 215L146 273L151 297L129 335L182 302L211 299L259 274L224 301L202 311L177 313Q100 355 96 400L84 428L103 468Q100 522 83 555Z M44 557Q94 455 68 427Q97 440 83 496L78 485Q80 518 44 557M81 401L90 369L118 347L91 378Z M125 329L136 299L135 280Q153 298 125 329','slate')
    +path('M65 462Q52 415 28 391L38 360L18 324L48 358L42 383L75 417Z M97 222L75 205L44 140L68 178L81 201L95 209Z M148 239Q173 202 209 211L255 189L223 211L200 217Z','slate')
    +line('M31 536L59 486L63 451M98 475L77 423L87 396M97 356L123 327L136 304M112 247L135 263L158 219M161 207L162 179L179 159','#ad8258',1.2);
  const frost=winter?path('M40 380L45 356L67 402L39 385ZM73 370L111 340L93 363ZM130 334L180 298L210 296L247 279L204 304L179 304ZM152 230Q176 202 206 207L237 195L213 211L188 212ZM163 170L184 147L209 145L181 156Z','#fff8e8','#667583',.75):'';
  const shoots=[
    [[169,178],[190,154,12],[217,138,7],[224,112,10],[267,92,5]],
    [[213,140],[246,133,11],[271,114,6]],
    [[158,217],[191,211,10],[225,205,13],[253,188,6],[266,168,4]],
    [[193,211],[211,231,7],[235,237,9]],
    [[119,270],[102,238,12],[94,215,6],[108,180,10],[100,151,5]],
    [[94,216],[67,191,9],[53,155,7],[27,138,4]],
    [[107,180],[139,159,7],[149,137,5]],
    [[172,310],[199,305,12],[229,293,7],[255,274,11],[272,252,4]],
    [[199,305],[214,332,8],[246,344,11],[266,334,4]],
    [[66,414],[36,383,10],[43,358,6],[22,329,11],[22,295,4]],
    [[94,401],[128,371,8],[149,373,10],[176,361,4]],
    [[225,205],[245,216,4],[270,215,7]],
    [[172,310],[167,271,8],[181,248,4]],
    [[67,191],[41,197,7],[26,187,4]],
    [[110,342],[74,309,10],[63,273,5],[38,254,7]],
    [[73,309],[89,295,5],[87,275,4]],
    [[246,344],[251,364,6],[270,380,5]]
  ];
  const rock=path('M-5 610L7 541L25 511L51 517L87 463L114 453L138 476L134 503Q172 519 162 547L193 535L221 564L243 610Z M60 556Q64 526 91 500L98 475L119 468L124 496L96 524L89 549Z M112 547Q113 525 132 523L147 538L131 560Z M15 566L28 529L42 537L38 565L24 583Z M169 576L191 551L208 570L195 588Z M64 585Q90 549 104 573L100 588L75 598Z','slate')
    + line('M3 578L26 519L51 526L44 548M51 583L75 561L95 554L101 530L128 504L134 478M115 596L107 562L127 571L155 545M137 592L170 553L188 543M211 566L219 591','#a6ac94',1.25)
    + (winter?path('M-4 555L23 508L51 513L89 454L117 448L137 472L111 460L91 466L59 517L53 532L24 519ZM130 508Q153 501 164 534L145 520ZM146 563L186 531L220 561L191 543Z','#fffbea','#63768a'):'');
  const burrs=path('M82 411Q114 404 102 388Q124 409 82 419M105 351Q91 338 94 330L101 336L102 320L112 337M118 280L108 271L113 251L126 263M56 493L31 469L33 450L52 458L41 461L63 473','slate')
    +line('M84 476Q62 512 84 520Q92 494 106 482M79 437Q68 415 84 395M154 226Q160 217 161 192','#ab7444',1);
  return trunk+burrs+frost+shoots.map(twig).join('')+rock;
}

function stoneLamp(){
  const roof=mirror(path('M0 0Q26 44 76 55L68 62L16 65H0Z'+repeat(6,i=>`M${4+i*10} 57Q${4+i*8} 56 ${1+i*2} ${14+i*5}Q${10+i*7} 53 ${10+i*10} 57Z`),'slate')
    +path('M0 -3Q33 40 77 52L68 56L58 54L57 60L54 52Q29 45 0 7Z','#fff8e4','#5e6469')
    +line('M0 61L66 58',gilt)+line('M59 63v8')+dot(59,72,2,'gold'));
  const base=path('M-14 133L-10 188L-23 201H23L10 188L14 133Z M0 141L6 162L0 187L-6 162Z','slate')
    +mirror(path('M0 115H37L46 122L21 132L18 139H0ZM0 194H23L41 213L54 216L58 225H0Z'+flower(24,209,6)+flower(13,124,6),'slate')
      +line('M8 142V188M0 119H39M0 134H18M0 217H50','#c7ab80')
      +repeat(3,i=>at(11*i,213,path('M0 0Q-9 -6 0 -18Q9 -6 0 0ZM0 -4L-2 -8L0 -13L2 -8Z','blue'),i*23)))
    +path('M0 -24Q-18 -7 0 -2Q18 -7 0 -24Z M0 -19L4 -10L0 -6L-4 -10Z','gold')+dot(0,-2,7,'slate');
  const frame=mirror(path('M0 62H36V70H33V108L38 116H0V109H12V70H0Z M17 70H28V109H17Z','slate')+
    line('M0 69V110M0 78L12 90L0 102M0 85L6 90L0 95M17 78H28L17 90L28 102H17M0 74H12M0 105H12M22 70V79M22 102V110',ink,1.25));
  return at(1044,386,glow(dot(0,89,79,'light','none')+path('M-31 67H31V111H-31Z','#ffdc75','none')+dot(0,91,14,'#fff8b1','none'))+
    hide(base+frame+roof),0,.96,.93);
}

function snow(){
  const ridge=path('M0 389L76 367L193 397L276 372L355 401L396 395L530 446L631 415L681 431L740 409L938 464L1060 410L1200 386V604H0Z','blue','none')
    +path('M0 443Q162 376 303 486T651 531L741 499H866L940 514L1100 456L1200 447V604H0Z','slate','none')
    +path('M555 554L742 495L865 496L951 516L850 502H740Z','#f9f6ea','none');
  const flakes = repeat(26,i=>{
    const x=(i*181+309)%1170, y=x>256&&x<944?368+i*47%170:63+i*91%367;
    return at(x,y,bob(5,9,.58+i*.014,i,i%4===0?
      path('M0 0Q-13 -10 -8 -13Q0 -14 0 0','rose','#6f2216',.7):
      path(flower(0,0,3+i%5),'#fffdf0','#b8bfca',.5)),i*61);
  });
  const peaks=path('M196 398L276 369L361 404L278 379L298 397L268 382ZM518 451L628 412L681 430L739 407L795 430L740 416L706 440L718 424L680 438L630 420L596 448L612 427Z M970 445L1060 406L1199 381L1156 401L1169 390L1060 417Z','#fffdf5','none');
  const pine=path('M-3 0L0 -56L3 0Z M0 -70L-13 -44L-6 -47L-21 -25L-9 -28L-28 -9L-2 -16L26 -8L10 -25L21 -22L7 -44L14 -41Z','slate','none')
    +line('M-22 -14L-4 -22L18 -16M-15 -29L0 -36L14 -31M-8 -48L0 -55L9 -49','#fffdf5',1.5);
  const grove=repeat(7,i=>at(619+i*16,538-i*5,pine,0,.45+.17*Math.sin(2*i)))
    +repeat(5,i=>at(884+i*17,504+i*3,pine,0,.64+.21*Math.cos(2*i)));
  return scene('snow',hide(`<g opacity=".24">${ridge+peaks}</g><g opacity=".30">${grove}</g>`)+`<g opacity=".67">${at(801,399,tower(true),0,1,.89)}</g>`+
    hide(plumTree(true))+stoneLamp()+at(398,500,actor('winter',158,lantern()),0,.88,.96)+hide(flakes),robeCuts());
}

// 鱼戏莲间。All leaf cuts fan out from the petiole, with a second lip
// curling back across the front. The two wings use different heights and turns.
function lotusLeaf(){
  const veins=repeat(13,i=>{
    const u=(i-6)/6, x=78*u, y=-35+u*u*30;
    return `M${pt(x*.09,4+y*.09)}Q${pt(x*.64,y*.29)} ${pt(x,y)}Q${pt(x*.66+4,y*.44)} ${pt(x*.09,6+y*.09)}Z M${pt(x*.6,y*.44)}q${pt(-u*4+2,-7)} ${pt(-u*3-5,-11)}q${pt(5-u,8)} ${pt(u*3+5,11)}Z`;
  });
  const pad='M-90 -10Q-83 -32 -62 -30Q-60 -43 -42 -39Q-32 -53 -14 -43Q0 -53 21 -41Q38 -49 51 -34Q74 -38 79 -18Q97 -13 89 2Q74 22 44 19Q13 33 -14 19Q-45 28 -62 13Q-81 19 -90 -10Z';
  return path(pad+veins,'jade',ink,.95)
    +line('M-88 -9Q-71 -28 -59 -26Q-54 -39 -40 -35Q-25 -47 -12 -39Q5 -47 20 -37Q40 -43 51 -31Q73 -33 76 -14',gilt)
    +path('M-90 -10C-61 23 -38 -6 -15 6L0 9L-9 -4C11 -2 18 18 46 6Q73 -3 89 0Q84 18 56 17Q29 35 9 21Q-13 28 -33 18Q-57 24 -65 13Q-82 15 -90 -10Z'+repeat(11,i=>`M${-60+i*12} ${11+4*Math.sin(i*.35)}q6 7 11 0q-7 3 -11 0`),'teal')
    +line('M-85 -3Q-60 19 -40 9T0 14M9 5Q26 18 47 10T85 3','#89d09e');
}
function lotus(bud){
  const petal = c=>path('M0 1C-34 -15 -3 -35 0 -49C-1 -35 34 -15 0 1Z M0 -5Q-5 -23 0 -41Q-2 -18 0 -5M-4 -6Q-16 -17 -5 -31Q-11 -17 -4 -6M3 -6Q16 -15 5 -29Q10 -13 3 -6',c,ink,.75)
    +line('M0 -3Q4 -17 1 -34','#ffbc73');
  if(bud) return petal('rose')+mirror(at(0,0,petal('jade'),17,.51));
  return repeat(7,i=>at(0,0,petal(i%2?'rose':'red'),(i-3)*24,1.05,.96+.09*Math.cos(i*2)))+
    repeat(11,i=>line(`M0 1L${pt((i-5)*3,-18+(i-5)**2*.35)}`,gilt)+dot((i-5)*3,-18+(i-5)**2*.35,1.6,'gold'))+
    repeat(5,i=>at(0,3,petal(i%2?'red':'rose'),(i-2)*40,1,.52+.12*Math.abs(i-2)))+
    mirror(at(0,5,petal('jade'),70,.36));
}
function lotusWing(right){
  const stem=(x,y,b)=>{
    const h=605-y;
    return path(`M${x-2} ${y}q${pt(b,h*.5)} 8 ${h}h5q${pt(b-1,-h*.5)} -10 ${-h}Z`,'jade',ink,.8)
      +repeat(9,i=>{
        const t=(i+1)/10;
        return at(x+2*t*(1-t)*b+9*t*t,y+h*t,path('M0 0L6 -5L1 3Z','gold',ink,.65),0,i%2?1:-1,1);
      });
  };
  const plant=(x,y,b,art,a,s)=>stem(x,y,b)+at(x,y,art,a,s);
  return plant(106,right?421:452,36,lotusLeaf(),right?14:-12,.96)
    +plant(277,right?468:440,32,lotus(true),19,.96)
    +plant(67,542,-28,lotusLeaf(),12,.64)
    +plant(208,right?449:416,-46,lotus(false),right?-9:8,1.08)
    +plant(225,right?526:511,24,lotusLeaf(),-14,1.07)
    +plant(138,563,-22,lotus(false),-16,.68);
}

function scaleMesh(){
  // Offset every second rank. The crescent left on the trailing edge is the scale.
  const rows=[3,5,6,7,7,7,7,6,5,4];
  const holes=rows.map((n,j)=>repeat(n,i=>{
    const x=16+8*j, y=-6-j*.85+(i-(n-1)/2)*8;
    return `M${pt(x-3.8,y)}q3 -1 4.6 -3.45q.1 2.6 2.4 3.45q-2.3 1.1 -2.4 3.45q-1.6 -2.45 -4.6 -3.45Z`;
  })).join('');
  return mask('scales',path(holes,'#000','none'));
}
function koi(amber){
  const c=amber?'gold':'red', contrast=amber?'red':'gold';
  const tail=path('M4 -6C-27 -3 -19 -58 -71 -50Q-53 -46 -58 -29Q-52 -31 -53 -22Q-39 -8 -20 -4C-46 -5 -48 23 -76 30Q-55 37 -49 32L-54 37C-28 38 -13 4 4 5Z'+
    repeat(5,i=>`M-10 -5Q${pt(-43+i*3,-7-i*6)} ${pt(-54,-32-i*3)}Q${pt(-41+i*3,-12-i*6)} -10 -5Z M-12 1Q${pt(-29,4+i*6)} ${pt(-57,24+i*1.6)}Q${pt(-28,9+i*6)} -12 1Z`),contrast,ink,.92)
    +line('M-2 -1C-38 -13 -27 -39 -63 -47M-6 2C-39 8 -35 25 -67 30',gilt);
  const fin=path('M0 0C-17 4 -10 32 -51 34Q-35 26 -35 16Q-34 13 -40 12C-24 8 -31 -7 -4 -7Z'+
    repeat(4,i=>`M-4 -3Q${pt(-28+i*4,2+i*6)} ${pt(-38+i*4,26+i)}Q${pt(-26+i*4,6+i*6)} -4 -3`),contrast,ink,.85)
    +line('M-5 1Q-20 24 -40 30',gilt);
  const body='M-5 -6C21 -9 37 -49 94 -38Q118 -31 124 -17Q117 2 90 10C42 24 25 5 -5 5Z';
  const bone=path(body,c)+line('M3 -4Q44 -19 84 -14M14 -9C43 -24 46 -39 89 -34M12 3Q47 17 86 8',gilt)
    +repeat(8,i=>line(`M${pt(20+i*8,-10-i*.7)}q-4 5 -1 10`,'#893816',.7));
  const head=path('M91 -38Q113 -36 128 -15L123 -13L126 -11Q114 1 88 10Q73 4 83 -8Q74 -23 91 -38Z M91 -33Q75 -21 89 -10Q81 -20 91 -33M88 5Q109 2 117 -9Q99 1 88 5',c)
    +path('M97 -23Q106 -38 115 -21Q104 -14 97 -23Z M100 -23Q106 -31 112 -22Q106 -17 100 -23Z','gold')
    +dot(106,-23,3.1,gilt,ink,.7)+dot(106,-23,2,ink)+dot(105,-24,.85,'#fff2ab','none')
    +line('M115 -13Q120 -10 124 -13M124 -14C142 -35 152 -13 141 -14M123 -11C142 -1 138 10 148 3',ink,1.1)
    +pin(88,-9);
  return rod(88,-9,19,217)+rod(1,0,-18,214)+
    sway(0,0,6,2.45,amber?3:0,tail)+at(81,-33,fin,18,1.17,-.8)+at(51,9,fin,0,.72)+
    pierce('scales',bone)+line(body,ink,.92)+sway(88,-9,2,1.64,1,head)+sway(84,-2,7,2.22,1,at(84,-2,fin,4,1,.87))+pin(84,-2)+pin(0,0);
}
function shoal(){
  const grass=repeat(16,i=>at(10+i*78,608,path('M0 0Q-48 -51 6 -153Q-37 -44 8 0Q-8 -76 66 -121Q-3 -51 16 0','jade','none'),0,1,.65+.29*Math.sin(i)));
  const far=grass+repeat(5,i=>at(328+i*139,548+19*Math.cos(i*2),lotusLeaf(),i*8-16,.68));
  return scene('shoal',hide(`<g opacity="0.28">${far}</g>`+lotusWing(false)+at(1200,0,lotusWing(true),0,-1,1)
    +bob(5,6,1.13,0,at(421,499,koi(false),-2,.94))
    +bob(5,6,1.13,3.14,at(789,454,koi(true),-17,-.91,.91))+water('teal')),scaleMesh());
}

export const SCENE_SVGS_PART2 = { shoal:shoal(), bridge:bridge(), snow:snow() };
