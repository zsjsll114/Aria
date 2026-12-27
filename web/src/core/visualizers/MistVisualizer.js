import { latinAdvance, penPlan, tracePen } from './mistWriting.js';
import { VisualizerBase } from './VisualizerBase.js';
import { makeWindow, pane } from './mistWindow.js';
import { fitNotes, fitWriting, letters } from './mistLayout.js';
import {
  adaptEmotionColorForSurface,
  buildWordColorRanges,
  emotionWordsStamp,
  resolveActiveEmotionWords,
} from './wordColoring.js';
export { rowsFor } from './mistLayout.js';

const clamp = t=>Math.min(1,Math.max(0,t));
const ease = t=>clamp(t)**2*(3-2*clamp(t));
const mix = (a,b,t)=>a+(b-a)*t;
const wordText = w=>String(w.text ?? w.word ?? '');
const textOf = l=>String(l?.original || l?.text || l?.words?.map(wordText).join('') || '').trim();
const startOf = l=>Number(l.start ?? l.time ?? 0);
// Map timestamps to the shaped line, retaining spaces missing from the cue.
export function mistClock(line,text,next) {
  const start = startOf(line);
  const spans = [];
  let offset = 0;
  for (const word of line.words || []) {
    const token = wordText(word);
    if (!token.trim()) continue;
    const pos = text.indexOf(token,offset);
    const from = Number(word.start ?? word.startTime);
    const to = Number(word.end ?? word.endTime ?? (from+Number(word.duration)));
    if (pos<0 || !(to>from)) {
      spans.length = 0;
      break;
    }
    offset = pos+token.length;
    spans.push({from,to,offset});
  }
  const end = Math.min(next,Math.max(spans.at(-1)?.to || 0,
    Number(line.end) || start+(Number(line.duration) || (spans.length ? 0 : 4500))));
  if (!spans.length) spans.push({from:start,to:Math.max(start+1,end),offset:text.length});
  spans.at(-1).offset = text.length;
  return {end, at(ms) {
    let x = 0;
    for (const span of spans) {
      if (ms<span.to) return mix(x,span.offset,clamp((ms-span.from)/(span.to-span.from)));
      x = span.offset;
    }
    return text.length;
  }};
}

export function mistIndex(lines,ms) {
  let lo=0,hi=lines.length;
  while (lo<hi) {
    const mid=(lo+hi)>>1;
    if (startOf(lines[mid])<=ms) lo=mid+1;
    else hi=mid;
  }
  return lo-1;
}

// Plan from song time, never playback history. A seek into a verse must
// reconstruct the older writing in exactly the same places.
export function mistPhrases(lines) {
  const cues=[];
  let first=0;
  let verse=0;
  const heard=new Set();
  const finish=()=>{
    while (first<cues.length) {
      const left=cues.length-first;
      const pair=left>4 && (/[。！？!?…]$/u.test(cues[first+1].text) ||
        cues[first+2].start-cues[first+1].clock.end>=700 ||
        cues[first+2].start-cues[first].start>9600);
      const count=left===4 || pair ? 2 : Math.min(left,3);
      // Give a short refrain (or a held phrase) more space on the glass.
      const group=cues.slice(first,first+count);
      const scores=group.map(c=>(heard.has(c.text) ? 1.4 : 0)+
        Math.min(6,(c.clock.end-c.start)/1000)/Math.sqrt(letters(c.text).length));
      const side=[-1,1,0,1,-1,0][verse++%6];
      const best=Math.max(...scores);
      const focus=side<0 ? scores.indexOf(best) : scores.lastIndexOf(best);
      for (let slot=0;slot<count;slot++) {
        const cue=group[slot];
        const hero=slot===focus;
        const indent=side===0 ? (slot-(count-1)*.5)*.38 :
          side*(hero ? .46 : slot<focus ? .31 : .46-.19*(slot-focus));
        Object.assign(cue,{slot,count,first,hero,indent,side});
        heard.add(cue.text);
      }
      first+=count;
    }
  };
  lines.forEach((line,index)=>{
    const text=textOf(line);
    if (!text) return;
    const start=startOf(line);
    const prev=cues.at(-1);
    if (prev && start-prev.clock.end>=1750) finish();
    const until=lines[index+1] ? startOf(lines[index+1]) : Infinity;
    cues.push({index,text,start,clock:mistClock(line,text,until)});
  });
  finish();
  for (const cue of cues) {
    const {first,slot,count,clock}=cue;
    const last=cues[first+count-1];
    const next=cues[first+count];
    // Clear the upper band before the next verse starts. The lower
    // lines can linger beneath it until the finger needs that space.
    const turn=Math.min(next?.start ?? Infinity,last.clock.end+1600);
    // A two-line verse starts lower and reaches into the old middle band.
    const band=next?.count===2 && count===3 ? Math.max(0,slot-1) : slot;
    const reuse=next && cues[first+count+Math.min(band,next.count-1)];
    const tail=Math.min(slot*1150, (reuse?.start ?? Infinity)-turn);
    cue.gone=turn+tail;
    cue.cool=Math.min(clock.end,cues[first+slot+1]?.start ?? Infinity);
    cue.mist=Math.max(cue.cool, cue.gone-3400);
  }
  return cues;
}

// Drift the condensation towards the new group while the last line is
// settling. Time-based blending also works when scrubbing backwards.
export function mistFocus(cues,at,ms) {
  if (at<0) return cues[0]?.side ?? 0;
  const {first,count,side}=cues[at];
  const next=cues[first+count];
  if (!next) return side;
  const span=Math.min(2100,(next.start-cues[first].start)*.42);
  return mix(side,next.side,ease(1+(ms-next.start)/Math.max(1,span)));
}

export function mistAge(cue,ms) {
  const elapsed=Math.max(0,ms-cue.cool);
  const haze=ease((ms-cue.mist)/Math.max(1,cue.gone-cue.mist));
  return {haze, strength:(1-.61*ease(elapsed/740))*(1-haze)};
}

export class MistVisualizer extends VisualizerBase {
  getModeId() { return 'mist'; }

  onInit() {
    this.canvas = pane(1,1);
    this.viewContainer.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.low = document.documentElement.classList.contains('is-software-renderer') ||
      document.body.matches('.perf-low, .perf-minimal');
    this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.ms = 0;
    this._emotionStamp = '';
    this.refreshPane = ()=>this.invalidate();
    document.fonts.addEventListener('loadingdone',this.refreshPane);
    this.reduce.addEventListener('change',this.refreshPane);
  }

  destroy() {
    document.fonts.removeEventListener('loadingdone',this.refreshPane);
    this.reduce.removeEventListener('change',this.refreshPane);
    this.scene = this.wiped = this.pages = this.cues = null;
    super.destroy();
  }

  onResize(w,h) {
    if (!w || !h) return;
    const scale = Math.min(window.devicePixelRatio || 1,this.low ? 1 : 2,Math.sqrt(3200000/(w*h)));
    const width=Math.max(1,Math.round(w*scale)), height=Math.max(1,Math.round(h*scale));
    if (width!==this.w || height!==this.h) {
      this.w=this.canvas.width=width;
      this.h=this.canvas.height=height;
      this.wiped=pane(width,height);
      this.scene=null;
    }
    // Read the actual chrome once per resize. The offset rail stays live
    // during lyrics; title/transport bars are not part of a settings preview.
    const bounds=this.viewContainer.getBoundingClientRect();
    const top=this.container.querySelector('.top-action-buttons')?.getBoundingClientRect();
    const bottom=this.container.querySelector('.bottom-control-bar')?.getBoundingClientRect();
    const rail=this.container.querySelector('.lyric-offset-control');
    const nav=this.container.classList.contains('player-container') && document.getElementById('ariaWsRail');
    const margin=Math.max(w*.08,(rail?.offsetWidth || 0)+21,(nav?.offsetWidth || 0)+9);
    this.safe=Math.max(w*.51,w-2*margin)*scale;
    const y0=top?.height ? Math.min(h*.36,Math.max(h*.1,top.bottom-bounds.top+7)) : h*.1;
    const y1=bottom?.height ? Math.max(h*.62,Math.min(h*.85,bottom.top-bounds.top-7)) : h*.85;
    this.center=(y0+y1)*scale*.5;
    this.span=(y1-y0)*scale;
    this.compact=y1-y0<265 && Boolean(top?.height || bottom?.height);
    this.scale=scale;
    this.onApplySettings();
  }

  onApplySettings() {
    if (!this.w) return;
    const name = this.settings.mistScene || 'city';
    if (this.name!==name || !this.scene) {
      this.scene = makeWindow(this.w,this.h,name,this.low);
      this.name = name;
    }
    const custom=this.viewContainer.style.getPropertyValue('--vis-font-family');
    this.captionFamily=custom || '"Segoe UI", "Microsoft YaHei UI", sans-serif';
    this.family = custom ||
      'Georgia, KaiTi, "Kaiti SC", "Noto Serif SC", serif';
    this.invalidate();
  }

  onLyricsLoaded() {
    this.cues=mistPhrases(this.lines);
    this.invalidate();
  }

  invalidate() {
    this.pages = new Map();
    this.last = null;
    if (this.scene) this.update(this.ms/1000);
  }

  layout(cue) {
    const {ctx,w,h,safe,scale,compact} = this;
    const {index,text,hero,indent} = cue;
    const count=compact ? 1 : cue.count;
    const line = this.lines[index];
    const rtl = /[\u0590-\u08ff]/.test(text);
    const chars = letters(text);
    const translation=this.settings.showTranslation!==false && line.translation;
    const romaji=this.settings.showRomaji!==false && line.romaji;
    const subs=[{text:translation,roman:false},{text:romaji,roman:true}]
      .filter((s,i)=>s.text && s.text!==text && (!i || s.text!==translation));
    const multiplier = Number(this.settings.fontSize) || 1;
    const pitch = Math.min(this.span/count,h*(count===3 ? .218 : count===2 ? .292 : .49));
    const desired = Math.min(h*(hero || compact ? .153 : .1),w*(hero ? .132 : .104))*
      (multiplier>4 ? multiplier/24 : multiplier);
    const sub = Math.min(w*.039,Math.max(scale*13.5,h*.03),scale*24);
    ctx.save();
    ctx.font='500 100px '+this.captionFamily;
    ctx.letterSpacing='0px';
    const {notes,total}=fitNotes(subs,s=>ctx.measureText(s).width/100,safe,pitch*.49,sub);
    const setFont = px=>{
      ctx.font = '500 '+px+'px '+this.family;
      ctx.letterSpacing = (/[\u3000-\u9fff]/.test(text) ? px*.06 : 0)+'px';
    };
    setFont(100);
    const shaped=rtl || /[\u0900-\u0eff]/.test(text);
    const widths = chars.map(s=>shaped ? ctx.measureText(s).width/100 :
      latinAdvance(s) ?? ctx.measureText(s).width/100);
    const maxWidth=safe*(w>h*1.28 && count>1 && cue.side ? .91 : 1);
    const measure=shaped ? s=>ctx.measureText(s).width/100 : null;
    const fit=fitWriting(chars,widths,measure,maxWidth,pitch*.92-total,desired);
    const {size,block}=fit;
    setFont(size);
    const base=this.center+(compact ? 0 : cue.slot-(count-1)*.5)*pitch;
    const gap=total ? Math.min(pitch*.035,size*.13) : 0;
    const center=base-(total+gap)/2;
    const widest=Math.max(block,...notes.map(n=>n.width));
    const x = w/2+(safe-widest)*(compact ? 0 : indent);
    const emoWords = resolveActiveEmotionWords(this.aiData);
    const emoRanges = emoWords.length ? buildWordColorRanges(text, emoWords) : [];
    const rows = fit.rows.map(({s,em,a,b},i)=>{
      const width = em*size;
      const y = center+(i-(fit.rows.length-1)*.5)*size*1.22;
      const pens = [];
      let at=0, distance=0;
      for (let j=a;!shaped && j<b;j++) {
        const token=chars[j];
        const advance=widths[j]*size;
        const plan=penPlan(token);
        pens.push({token,plan,at,x:distance,advance,latin:latinAdvance(token)!=null});
        distance+=advance;
        at+=token.length;
      }
      const rowOffset = chars.slice(0,a).join('').length;
      const rowEnd = rowOffset + s.length;
      const rowLeft = x - width / 2;
      const emotions = [];
      if (emoRanges.length && s.length) {
        for (const r of emoRanges) {
          const ra = Math.max(r.startOffset, rowOffset);
          const rb = Math.min(r.endOffset, rowEnd);
          if (rb <= ra) continue;
          let x0 = Infinity, x1 = -Infinity;
          const emPens = [];
          if (!shaped && pens.length) {
            for (const pen of pens) {
              const pa = rowOffset + pen.at;
              const pb = pa + pen.token.length;
              if (pa < rb && ra < pb) {
                emPens.push(pen);
                x0 = Math.min(x0, rowLeft + pen.x);
                x1 = Math.max(x1, rowLeft + pen.x + pen.advance);
              }
            }
          } else {
            const p0 = (ra - rowOffset) / s.length;
            const p1 = (rb - rowOffset) / s.length;
            x0 = rowLeft + (rtl ? 1 - p1 : p0) * width;
            x1 = rowLeft + (rtl ? 1 - p0 : p1) * width;
          }
          if (Number.isFinite(x0) && x1 > x0) {
            emotions.push({
              x0, x1, at: ra, to: rb, pens: emPens,
              color: adaptEmotionColorForSurface(r.color, { paperHex: '#0a1f30', minContrast: 5.4 }),
            });
          }
        }
      }
      return {s,x,y,width,offset:rowOffset,pens,shaped,emotions};
    });
    const style = {font:ctx.font,letterSpacing:ctx.letterSpacing,textAlign:'center',
      textBaseline:'middle',direction:rtl ? 'rtl' : 'ltr'};
    ctx.restore();
    // Crop the masks to this verse, not the entire width of a 4K window.
    const top = Math.floor(rows[0].y-size*.8);
    const left = Math.floor(x-block/2-size*.35);
    const mask = pane(Math.ceil(block+size*.7+2),Math.ceil(rows.at(-1).y+size*.8-top));
    const bottom=rows.at(-1).y+size*.5;
    let y=bottom+gap;
    for (const note of notes) {
      note.y=y+note.size*.62;
      y+=note.size*1.24;
    }
    /* 预烘焙字幕阴影位图（零每帧 shadowBlur 与 fillText） */
    let notesCanvas = null, notesTop = 0;
    if (notes.length) {
      const maxNoteSz = Math.max(...notes.map(n => n.size));
      const padY = Math.ceil(maxNoteSz * 0.9);
      notesTop = Math.floor(notes[0].y - padY);
      const notesBottom = Math.ceil(notes.at(-1).y + padY);
      const nw = Math.max(1, Math.ceil(Math.max(...notes.map(n => n.width)) + maxNoteSz * 1.4));
      const nh = Math.max(1, notesBottom - notesTop);
      notesCanvas = pane(nw, nh);
      const nctx = notesCanvas.getContext('2d');
      nctx.textBaseline = 'middle';
      nctx.textAlign = 'center';
      nctx.letterSpacing = '0px';
      nctx.shadowColor = '#efffffdd';
      nctx.shadowOffsetY = 0.8;
      nctx.fillStyle = '#0c2635';
      for (const note of notes) {
        nctx.globalAlpha = note.roman ? 0.86 : 1;
        nctx.font = '500 ' + note.size + 'px ' + this.captionFamily;
        nctx.direction = /[\u0590-\u08ff]/.test(note.s) ? 'rtl' : 'ltr';
        nctx.shadowBlur = note.size * 0.19;
        nctx.fillText(note.s, nw * 0.5, note.y - notesTop);
      }
      nctx.globalAlpha = 1;
    }
    return {cue,text,notes,notesCanvas,notesTop,sub,x,rows,style,size,rtl,mask,left,top,rim:pane(mask.width,mask.height),
      bottom,base,wide:widest,depth:y-rows[0].y+size*.5,hasEmotion:rows.some(r=>r.emotions.length>0)};
  }

  _drawPen(brush, page, row, pen, fraction, allowMeta) {
    const { size, top } = page;
    const left = row.x - row.width / 2;
    const { plan, token, at, advance, latin } = pen;
    const x = left + pen.x + advance / 2;
    if (!plan.strokes.length) {
      brush.save();
      brush.globalAlpha = ease(fraction);
      brush.fillText(token, x, row.y);
      brush.restore();
      return null;
    }
    const seed = token.codePointAt(0) + at * 17;
    const tilt = (latin ? .012 : .068) * Math.sin(seed);
    const y = row.y + size * ((latin ? .005 : .025) * Math.cos(seed * 3) - .075 * Math.sin(3 * pen.x / row.width));
    const width = latin ? size : Math.min(size, advance * 1.05);
    const height = latin ? size : size * (.98 + .038 * Math.sin(seed * 2));
    brush.save();
    brush.translate(x, y);
    brush.rotate(tilt);
    brush.scale(width, height);
    brush.translate(-.5, -.5);
    brush.lineWidth = latin ? Math.min(.079, .054 + .42 / size) :
      Math.min(.103, .049 + (.023 * Math.max(0, 1 - plan.strokes.length / 14)) + .6 / size);
    const point = tracePen(brush, plan, fraction);
    let tip = null;
    if (allowMeta) {
      if (!latin && !pen.bead && (seed % 3 === 0 || row.pens.length < 4)) {
        let lowest = [0, 0];
        for (const stroke of plan.strokes) for (const p of stroke.points) {
          if (p[1] > lowest[1]) lowest = p;
        }
        const p = brush.getTransform().transformPoint({ x: lowest[0], y: lowest[1] });
        pen.bead = { x: p.x + page.left, y: p.y + top + size * .02 };
      }
      if (point) {
        const p = brush.getTransform().transformPoint({ x: point[0], y: point[1] });
        tip = { x: p.x + page.left, y: p.y + top };
      }
    }
    brush.restore();
    return tip;
  }

  write(page,cursor,mask=page.mask) {
    const {top,rows,style,rtl}=page;
    const brush=mask.getContext('2d');
    brush.clearRect(0,0,mask.width,mask.height);
    brush.save();
    Object.assign(brush,style);
    brush.translate(-page.left,-top);
    brush.lineCap='round';
    brush.lineJoin='round';
    brush.fillStyle=brush.strokeStyle=mask===page.mask ? '#fff' : '#0a2538';
    let tip;
    for (const row of rows) {
      const left=row.x-row.width/2;
      // Keep connected scripts shaped as a full run.
      if (row.shaped) {
        const n=clamp((cursor-row.offset)/row.s.length);
        brush.save();
        brush.beginPath();
        brush.rect(left+(rtl ? 1-n : 0)*row.width,0,n*row.width,this.h);
        brush.clip();
        brush.fillText(row.s,row.x,row.y);
        brush.restore();
        continue;
      }
      for (const pen of row.pens) {
        const {token,at}=pen;
        const fraction=clamp((cursor-row.offset-at)/token.length);
        if (!fraction) break;
        if (!token.trim()) continue;
        const nextTip = this._drawPen(brush, page, row, pen, fraction, true);
        if (nextTip) tip = nextTip;
      }
    }
    brush.restore();
    return tip;
  }

  update(seconds=0) {
    if (!this.scene) return;
    const emoStamp = emotionWordsStamp(this.aiData);
    if (emoStamp !== this._emotionStamp) {
      this._emotionStamp = emoStamp;
      this.pages = new Map();
      this.last = null;
    }
    const ms = this.ms = seconds*1000;
    const cues=this.cues || [];
    const at=mistIndex(cues,ms);
    const index=mistIndex(this.lines,ms);
    const reduced=this.reduce.matches;
    if (this.last!=null && index===this.activeLineIndex && reduced===this.reduced) {
      // With motion disabled, only a cue or verse-end boundary changes
      // the static text. Don't composite the same window at playback Hz.
      const expiry=cues[at]?.gone ?? Infinity;
      if (reduced && (ms<expiry)===(this.last<expiry)) return;
      if (!reduced && ms>=this.last && ms-this.last<(this.low ? 40 : 20)) return;
    }
    if (index!==this.activeLineIndex || this.last==null) {
      this.viewContainer.setAttribute('aria-label',textOf(this.lines[index]));
    }
    this.reduced=reduced;
    this.last=ms;
    this.activeLineIndex=index;
    const visible=[];
    for (let i=Math.max(0,at-(this.compact ? 0 : 2));i<=at;i++) {
      const cue=cues[i];
      if (reduced ? ms>=cues[at].gone || cue.first!==cues[at].first : ms>=cue.gone) continue;
      let page=this.pages.get(i);
      if (!page) {
        page=this.layout(cue);
        this.pages.set(i,page);
      }
      const {clock,start,text}=cue;
      const cursor=reduced || ms>=clock.end ? text.length : clock.at(ms+Math.min(235,(clock.end-start)*.14));
      // A faint impression of the current line makes it readable before
      // the finger reaches the end, including held rests before word one.
      if (cursor<text.length && !page.guide) {
        page.guide=pane(page.mask.width,page.mask.height);
        this.write(page,text.length,page.guide);
      }
      if (cursor!==page.cursor) {
        page.tip=this.write(page,cursor);
        page.cursor=cursor;
      }
      if (cursor===text.length) page.guide=null;
      const {strength,haze}=mistAge(cue,ms);
      page.strength=reduced ? (i===at ? 1 : .41) : strength;
      page.bloom=page.strength*(reduced ? 1 : .35+.65*ease((ms-start)/380));
      page.ink=haze && !reduced ? this.condense(page,haze) : page.mask;
      visible.push(page);
    }
    for (const i of this.pages.keys()) {
      if (i<at-(this.compact ? 0 : 2) || i>at || ms>=(reduced ? cues[at] : cues[i]).gone) this.pages.delete(i);
    }
    const {ctx,w,h} = this;
    const t = reduced ? 0 : Math.max(0,seconds);
    this.scene(ctx,t,this.settings,visible.length ? paint=>{
      const brush=this.wiped.getContext('2d');
      brush.clearRect(0,0,w,h);
      paint(brush,visible);
      brush.save();
      for (const page of visible) if (page.guide) {
        brush.globalAlpha=page.strength*.56;
        brush.drawImage(page.guide,page.left,page.top);
      }
      brush.globalCompositeOperation='destination-out';
      brush.shadowColor='#000';
      brush.shadowBlur=0;
      for (const page of visible) {
        brush.globalAlpha=page.strength**2;
        if (!page.inkSoft || page.inkSoftSrc !== page.ink || page.inkSoftCursor !== page.cursor) {
          const pad = Math.ceil(page.size * 0.16);
          const sw = page.ink.width + pad * 2;
          const sh = page.ink.height + pad * 2;
          if (!page.inkSoft || page.inkSoft.width !== sw || page.inkSoft.height !== sh) {
            page.inkSoft = pane(sw, sh);
          }
          const sc = page.inkSoft.getContext('2d');
          sc.clearRect(0, 0, sw, sh);
          sc.shadowColor = '#000';
          sc.shadowBlur = page.size * 0.055;
          sc.drawImage(page.ink, pad, pad);
          sc.shadowBlur = 0;
          page.inkSoftPad = pad;
          page.inkSoftSrc = page.ink;
          page.inkSoftCursor = page.cursor;
        }
        brush.drawImage(page.inkSoft, page.left - page.inkSoftPad, page.top - page.inkSoftPad);
      }
      brush.restore();
      ctx.drawImage(this.wiped,0,0);
    } : null,reduced ? 0 : mistFocus(cues,at,ms));
    for (const page of visible) this.details(page,ms,reduced);
  }

  // Moisture returns in uneven patches, with the oldest strokes closing first.
  condense(page,haze) {
    const {mask,size,cue}=page;
    page.frost ??= pane(mask.width,mask.height);
    const c=page.frost.getContext('2d');
    c.clearRect(0,0,mask.width,mask.height);
    c.save();
    if (!this.low) {
      page.soft ??= pane(mask.width,mask.height);
      if (page.softCursor!==page.cursor) {
        const soft=page.soft.getContext('2d');
        soft.clearRect(0,0,mask.width,mask.height);
        soft.filter='blur('+size*.036+'px)';
        soft.drawImage(mask,0,0);
        page.softCursor=page.cursor;
      }
      c.globalAlpha=haze;
      c.drawImage(page.soft,0,0);
    }
    c.globalAlpha=1-haze;
    c.drawImage(mask,0,0);
    c.globalAlpha=1;
    c.globalCompositeOperation='destination-in';
    const g=c.createLinearGradient(0,0,mask.width,0);
    const n=Math.min(90,Math.ceil(mask.width/(size*.43)));
    for (let i=0;i<=n;i++) {
      const x=i/n;
      const order=page.rtl ? 1-x : x;
      const wet=1-ease(haze*1.9-order*.9+.24*Math.sin(i*2.1+cue.index)-.25);
      g.addColorStop(x,'rgba(0,0,0,'+wet+')');
    }
    c.fillStyle=g;
    c.fillRect(0,0,mask.width,mask.height);
    c.restore();
    return page.frost;
  }

  details(page,ms,reduced) {
    const {ctx}=this;
    const {size,ink:mask,left,top,tip,cursor,strength:visibility}=page;
    ctx.save();
    const accent=this.settings.highlightColor && this.settings.highlightColor!=='#ffffff'
      ? this.settings.highlightColor : '#c7e4e9';
    // Light scatters on the lower wet lip. The centre remains transparent.
    const wet=page.rim.getContext('2d');
    wet.clearRect(0,0,mask.width,mask.height);
    wet.drawImage(mask,0,0);
    wet.save();
    wet.globalCompositeOperation='source-in';
    wet.fillStyle=accent;
    wet.fillRect(0,0,mask.width,mask.height);
    wet.restore();
    // Keep the highlight on the rim, leaving the skyline visible in the
    // centre of the stroke. Remove its interior before compositing.
    wet.save();
    wet.globalCompositeOperation='destination-out';
    wet.drawImage(mask,0,-Math.max(1,size*.016));
    wet.restore();
    ctx.globalAlpha=visibility*.76;
    ctx.drawImage(page.rim,left,top+size*.014);
    wet.clearRect(0,0,mask.width,mask.height);
    wet.drawImage(mask,0,0);
    ctx.globalAlpha=visibility*.8;
    wet.save();
    wet.globalCompositeOperation='source-in';
    wet.fillStyle='#031826';
    wet.fillRect(0,0,mask.width,mask.height);
    wet.restore();
    ctx.drawImage(page.rim,left,top);
    if (page.hasEmotion) {
      for (const row of page.rows) {
        if (!row.emotions.length) continue;
        for (const em of row.emotions) {
          const reveal = clamp((cursor - em.at) / Math.max(1, em.to - em.at));
          if (reveal <= 0) continue;
          wet.clearRect(0,0,mask.width,mask.height);
          if (!row.shaped && em.pens && em.pens.length) {
            /* ★ 按精确字符笔画单独描绘情感词（零矩形 pad 溢出），彻底根治相邻字被切半误染 */
            wet.save();
            Object.assign(wet, page.style);
            wet.translate(-left, -top);
            wet.lineCap = 'round';
            wet.lineJoin = 'round';
            wet.fillStyle = wet.strokeStyle = em.color;
            for (const pen of em.pens) {
              const frac = clamp((cursor - row.offset - pen.at) / pen.token.length);
              if (!frac || !pen.token.trim()) continue;
              this._drawPen(wet, page, row, pen, frac, false);
            }
            wet.restore();
            /* 与当前凝结遮罩(page.ink)求交，保证起雾消散时情感词同步褪隐 */
            wet.save();
            wet.globalCompositeOperation = 'destination-in';
            wet.drawImage(mask, 0, 0);
            wet.restore();
            ctx.save();
            ctx.shadowColor = em.color;
            ctx.shadowBlur = size * .22;
            ctx.globalAlpha = visibility * .88;
            ctx.drawImage(page.rim, left, top + size * .01);
            ctx.shadowBlur = 0;
            ctx.globalAlpha = visibility * .62;
            ctx.drawImage(page.rim, left, top);
            ctx.restore();
          } else {
            /* 阿拉伯/天城文等连写脚本：无外扩 pad 零溢出精确裁切 */
            wet.drawImage(mask,0,0);
            wet.save();
            wet.globalCompositeOperation='source-in';
            wet.fillStyle=em.color;
            wet.fillRect(0,0,mask.width,mask.height);
            wet.restore();
            const span = em.x1 - em.x0;
            const clipX = page.rtl ? em.x1 - span * reveal : em.x0;
            const clipW = span * reveal;
            ctx.save();
            ctx.beginPath();
            ctx.rect(clipX, row.y - size * .78, clipW, size * 1.56);
            ctx.clip();
            ctx.shadowColor = em.color;
            ctx.shadowBlur = size * .22;
            ctx.globalAlpha = visibility * .88;
            ctx.drawImage(page.rim, left, top + size * .01);
            ctx.shadowBlur = 0;
            ctx.globalAlpha = visibility * .62;
            ctx.drawImage(page.rim, left, top);
            ctx.restore();
          }
        }
      }
    }
    if (!reduced && this.settings.mistDrops!==false && Number(this.settings.mistRain ?? 1)>0) {
      // A bead accumulates at the lowest bend of a freshly wiped letter.
      for (const row of page.rows) for (const pen of row.pens) {
        if (!pen.bead) continue;
        const age=cursor-row.offset-pen.at-pen.token.length;
        if (age<=0) continue;
        const {x,y}=pen.bead;
        const r=size*.027*ease(age*2);
        ctx.fillStyle='#02101eaa';
        ctx.beginPath(); ctx.ellipse(x,y+r,r,r*1.44,0,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='#d2f3ff';
        ctx.beginPath(); ctx.arc(x,y+r*1.63,r*.46,0,Math.PI*2); ctx.fill();
      }
    }
    if (tip && !reduced) {
      ctx.fillStyle='#cdecff';
      ctx.globalAlpha=visibility*.8;
      ctx.beginPath();
      ctx.arc(tip.x,tip.y+size*.038,Math.max(1,size*.019),0,Math.PI*2);
      ctx.fill();
    }
    ctx.textBaseline='middle';
    ctx.textAlign='center';
    ctx.letterSpacing='0px';
    const caption=reduced ? Number(page.cue.index===this.activeLineIndex) : 1-ease((ms-page.cue.cool)/1050);
    if (caption>0 && page.notesCanvas) {
      ctx.globalAlpha=visibility*caption;
      ctx.drawImage(page.notesCanvas, page.x - page.notesCanvas.width * 0.5, page.notesTop);
    }
    ctx.restore();
  }
}
