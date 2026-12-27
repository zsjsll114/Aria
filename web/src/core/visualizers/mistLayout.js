// Layout in ems, independent of the media clock. A row break must not
// change the UTF-16 offsets that the word timings refer to.
const segmenter = typeof Intl.Segmenter==='function' ? new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;
export const letters = s=>segmenter ? Array.from(segmenter.segment(s),v=>v.segment) : Array.from(s);

const stop = /^[，。！？、；：,.:;!?…）】》」』”’)]$/u;
const opening = /^[（【《「『“‘(]$/u;
const joined = /[\p{L}\p{N}\p{M}]/u;
const separate = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

const words=segmenter && new Intl.Segmenter('zh',{granularity:'word'});

// Segment just once per layout, not once per candidate or per frame.
// Character indices and Segmenter offsets differ after a surrogate pair.
function wordEdges(chars) {
  if (!words || !chars.some(c=>separate.test(c))) return null;
  const bounds=new Set(Array.from(words.segment(chars.join('')),s=>s.index));
  let offset=0;
  return chars.map(s=>{ offset+=s.length; return bounds.has(offset); });
}

function balancedRows(chars,widths,count,length,edges) {
  const rows=[];
  let start=0;
  // At most four passes, including for unusually long untimed lyrics.
  for (let left=count;left>1;left--) {
    let width=0, best=Infinity, at=start+1, used=0;
    for (let i=start+1;i<=chars.length-left+1;i++) {
      width+=widths[i-1];
      const a=chars[i-1], b=chars[i];
      const pair=a+b;
      const word=joined.test(a) && joined.test(b) && !separate.test(pair);
      const penalty = stop.test(b) || opening.test(a) || /\s/u.test(b) ? length :
        word ? length*.48 : stop.test(a) ? -2.1 :
        edges && !edges[i-1] ? 1.25 :
        /^(一起|我们|你们|他们|自己|没有|如果|因为|所以|还是|已经|曾经|以后|时候|这[个里]|那[个里])$/u.test(pair) ? 1 :
        /\s/u.test(a) ? -.65 : 0;
      const cost=Math.abs(width-length/left)+penalty;
      if (cost<=best) { best=cost; at=i; used=width; }
    }
    rows.push([start,at]);
    start=at;
    length-=used;
  }
  rows.push([start,chars.length]);
  return rows;
}

export function rowsFor(chars,widths,limit,maxRows=2) {
  const length=widths.reduce((a,b)=>a+b,0);
  const count=Math.min(chars.length,maxRows,Math.ceil(length/Math.max(.01,limit)));
  return balancedRows(chars,widths,count,length,count>1 ? wordEdges(chars) : null);
}

// Don't force a long phrase into two microscopic rows on a portrait window,
// or break a short phrase in two when the extra line barely helps.
export function fitWriting(chars,widths,measure,width,height,desired) {
  const length=widths.reduce((a,b)=>a+b,0);
  let best, score=-1, edges;
  for (let count=1;count<=Math.min(4,chars.length);count++) {
    if (count>1 && height/(1+1.22*(count-1))<=score) break;
    if (count===2) edges=wordEdges(chars);
    const runs=balancedRows(chars,widths,count,length,edges);
    const rows=runs.map(([a,b])=>{
      while (a<b && !chars[a].trim()) a++;
      while (b>a && !chars[b-1].trim()) b--;
      const s=chars.slice(a,b).join('');
      const em=measure ? measure(s) : widths.slice(a,b).reduce((sum,n)=>sum+n,0);
      return {a,b,s,em};
    });
    if (rows.some(row=>!row.s)) continue;
    const widest=Math.max(.01,...rows.map(r=>r.em));
    const size=Math.min(desired,height/(1+1.22*(count-1)),width/widest);
    const rank=size/(1+(count-1)*.13);
    if (rank>score) {
      best={rows,size,block:widest*size};
      score=rank;
    }
    if (size>=desired || (count===1 && size>=desired*.76)) break;
  }
  return best;
}

// Wrap each translation / pronunciation independently. Canvas' maxWidth
// parameter silently squashes glyphs, which can make a second language
// unreadable; scale the entire caption stack uniformly instead.
export function fitNotes(subs,measure,width,height,sub) {
  const notes=[];
  let total=0;
  for (const {text,roman} of subs) {
    const px=sub*(roman ? .85 : 1);
    const chars=letters(text);
    const spans=measure(text)*px<=width*1.1 ? [[0,chars.length]] :
      rowsFor(chars,chars.map(measure),width/px,3);
    const strings=spans.map(([a,b])=>chars.slice(a,b).join('').trim()).filter(Boolean);
    const lengths=strings.map(measure);
    const size=Math.min(px,width/Math.max(.01,...lengths));
    strings.forEach((s,i)=>{
      notes.push({s,roman,size,width:lengths[i]*size});
      total+=size*1.24;
    });
  }
  const scale=Math.min(1,height/Math.max(1,total));
  for (const note of notes) {
    note.size*=scale;
    note.width*=scale;
  }
  return {notes,total:total*scale};
}
