"""Real Aria entry, picker, media clock, WebGL2/Canvas2D lantern stage, offscreen poster and settings preview.
All page requests are intercepted. No server, user profile or real library.
"""
import base64
import io
import json
import mimetypes
import os
import wave
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright


WEB = Path(__file__).resolve().parents[1] / 'web'
ORIGIN = 'http://localhost:17938'
ART = os.getenv('ARIA_SHADOWPLAY_EVIDENCE')
sample = []
for i, text in enumerate(['风停了', '我们把岸边每一盏微光都装进渡船', '一声桨', '风停了',
                          'The river carries every light we left behind along the sleeping shore.',
                          '将旧日写成一封信', '走到很远，灯还亮着', '那时候我还不知道',
                          '和潮水一起醒来', '一片薄雾从岸边掠过',
                          '我们还会再相见', 'Before dawn, I watched the two sides of the river turn to silver.',
                          '在冬天留一束花', '风从高处把思念带回来', '到明早', '风停了',
                          '我听见另一边的回声']):
    sample.append(dict(original=text, start=1000+4000*i, end=4400+4000*i))
sample[0].update(translation='The wind is still.', words=[
    dict(text='风', start=1010, end=1750), dict(text='停了', start=1920, end=4100)])
sample[1].update(translation='The lamps come aboard.')
sample[2].update(wordTiming='synthesized', words=[dict(text='一声桨', start=9000, end=12400)])
sample[3].update(translation='The wind is still.')
sample[6].update(translation='The lights are still burning, far from home.')
sample[8].update(translation='Awake with the tide.')
sample[10].update(translation='We will meet again.')
sample[12].update(translation='Leave a little winter flower.')


def serve(route):
    url = urlsplit(route.request.url)
    if url.scheme + '://' + url.netloc != ORIGIN:
        return route.abort()
    if url.path.startswith('/api/'):
        return route.fulfill(json={})
    p = (WEB / unquote(url.path.lstrip('/'))).resolve()
    if not p.is_relative_to(WEB) or not p.is_file():
        return route.fulfill(status=404, body='')
    ct = {'.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html'}.get(
        p.suffix, mimetypes.guess_type(p.name)[0] or 'application/octet-stream')
    return route.fulfill(path=str(p), content_type=ct)


def silent():
    b = io.BytesIO()
    with wave.open(b, 'wb') as w:
        w.setparams((1, 1, 8000, 0, 'NONE', 'not compressed'))
        w.writeframes(bytes([128])*8000*70)
    return base64.b64encode(b.getvalue()).decode()


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('E2E_CHROMIUM_PATH'), headless=True)
        pg = browser.new_page(viewport={'width': 1280, 'height': 720}, service_workers='block')
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.add_init_script("localStorage.setItem('aria_oobe_done','1');localStorage.setItem('lyrics_player_performance',JSON.stringify({profile:'balanced',manuallyConfigured:true}));")
        pg.route('**/*', serve)
        pg.goto(ORIGIN+'/index.html', wait_until='domcontentloaded')
        pg.wait_for_function("!!window.Aria?.switchViewMode")
        pg.wait_for_timeout(1200)
        pg.evaluate("""async ([rows,wav])=>{
            document.querySelectorAll('#welcomeOverlay,#performanceDialog').forEach(el=>el.classList.add('hidden'));
            window.currentSongData={name:'影戏试唱',artist:'Aria QA',id:'fixture-shadowplay',source:'local'};
            window.lyrics=rows; window.lyricOffset=0;
            const a=document.querySelector('#audioPlayer'); a.muted=true;
            const bytes=Uint8Array.from(atob(wav),c=>c.charCodeAt(0));
            a.src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
            await new Promise((ok,no)=>{a.onloadedmetadata=ok; a.onerror=no});
            const cover='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50"><rect width="50" height="50" fill="#64352b"/><circle cx="25" cy="24" r="13" fill="#efd7a4"/></svg>');
            document.querySelectorAll('#bottomSongCover,.cover-image').forEach(e=>{if(e.tagName==='IMG')e.src=cover;});
            for(const [id,label] of [['bottomSongTitle','走马影试唱'],['bottomSongArtist','Aria']]){
              const e=document.getElementById(id);if(e)e.textContent=label;
            }
            window.at=async s=>{if(Math.abs(a.currentTime-s)>.0001){
                await new Promise(ok=>{a.addEventListener('seeked',ok,{once:true});a.currentTime=s;});
            } await new Promise(r=>requestAnimationFrame(r));};
        }""", [sample,silent()])
        pg.locator('#openViewModeBtn').dispatch_event('click')
        pg.wait_for_selector('#viewModeOverlay.visible')
        card=pg.locator('#viewModeOverlay .view-mode-card[data-mode="shadowplay"]')
        card.scroll_into_view_if_needed()
        if ART: card.screenshot(path=Path(ART)/'picker.png',animations='disabled')
        card.click(timeout=5500)
        pg.wait_for_function("window.mainVisManager?.activeInstance?.getModeId()==='shadowplay'",timeout=6000)
        pg.wait_for_timeout(500)
        def snap(name):
            if ART: pg.screenshot(path=Path(ART)/(name+'.png'),animations='disabled')
        def frame(sec,i,scene):
            pg.evaluate('s=>at(s)',sec)
            pg.wait_for_function('([i,scene])=>mainVisManager.activeInstance.activeLineIndex===i && mainVisManager.activeInstance.scene===scene',arg=[i,scene],timeout=3500)
            canvas_ok=pg.evaluate("()=>{const c=document.querySelector('.visualizer-stage-shadowplay .sp-canvas'); return !!(c && c.width>0 && c.height>0);}")
            assert canvas_ok, 'shadowplay canvas missing or zero-sized'
        render_tick = lambda: pg.locator('.visualizer-stage-shadowplay').get_attribute('data-render-tick')

        frame(1.4,0,'bough')
        lit=pg.locator('.sp-syllable').first.evaluate("(el)=>parseFloat(el.style.getPropertyValue('--sp-lit'))")
        assert 47<=lit<=58,lit
        snap('01-bough')
        pg.evaluate("document.querySelector('#audioPlayer').play()")
        pg.wait_for_timeout(450)
        pg.evaluate("document.querySelector('#audioPlayer').pause()")
        assert pg.locator('.sp-syllable').first.evaluate("(e)=>parseFloat(e.style.getPropertyValue('--sp-lit'))") > lit
        paused_tick=render_tick(); pg.wait_for_timeout(160); assert render_tick()==paused_tick

        frame(6.4,1,'ferry'); snap('02-ferry')
        frame(10,2,'bough'); assert not pg.locator('.sp-syllable').count()
        frame(14.5,3,'wings'); snap('03-wings')
        frame(18.2,4,'ferry')
        frame(12.6,-1,'bough')
        frame(1.4,0,'bough'); assert 47<=pg.locator('.sp-syllable').first.evaluate("(el)=>parseFloat(el.style.getPropertyValue('--sp-lit'))")<=58

        for width,height in [(390,740),(800,520),(1280,720)]:
            pg.set_viewport_size({'width':width,'height':height})
            for sec,idx,scene in [(1.4,0,'bough'),(6.4,1,'ferry'),(14.5,3,'wings'),(18.2,4,'ferry')]:
                frame(sec,idx,scene)
                pg.wait_for_timeout(90)
                dims=pg.locator('.sp-copy').evaluate('el=>[el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight]')
                assert dims[0]<=dims[1]+2 and dims[2]<=dims[3]+2,(width,idx,dims)
                if width==390 and idx in (0,1,3,4):snap('narrow-'+str(idx))

        acts=[(26.4,6,'lantern'),(34.4,8,'shoal'),(42.4,10,'bridge'),(50.4,12,'snow')]
        for sec,idx,scene in acts:
            frame(sec,idx,scene)
            assert pg.locator('.sp-original').inner_text()==sample[idx]['original']
            assert not pg.locator('.sp-syllable').count()
            snap('exp-'+scene)
            t1=render_tick()
            frame(sec+.62,idx,scene); assert render_tick()!=t1,(scene,t1)
            frame(1.4,0,'bough')
            frame(sec,idx,scene); assert render_tick()==t1,(scene,'backward seek')

        for w,h in [(390,740),(800,520),(1280,720)]:
            pg.set_viewport_size({'width':w,'height':h})
            for sec,idx,scene in acts+[(45.9,11,'bridge')]:
                frame(sec,idx,scene);pg.wait_for_timeout(80)
                assert pg.locator('.sp-original').evaluate('el=>el.closest(".sp-copy").scrollHeight<=el.closest(".sp-copy").clientHeight+2'),(w,idx,scene)
                if w==390 and idx!=11:snap('exp-narrow-'+scene)

        pg.emulate_media(reduced_motion='reduce'); frame(1.3,0,'bough')
        frozen=render_tick(); frame(2.2,0,'bough'); assert frozen==render_tick()
        for sec,idx,scene in acts:
            frame(sec,idx,scene)
            first=render_tick(); frame(sec+.65,idx,scene); assert first==render_tick(),scene
        frame(2.2,0,'bough')

        poster=pg.evaluate("""async()=>{const m=await import('/src/app/304-lyric-poster.js');
            const live=mainVisManager.activeInstance, before=live.current.text;
            const undo=live.stageForPoster(3), ok=live.current.text===lyrics[3].original && live.scene==='wings'; undo();
            const cv=await m.captureView(.55,3,'shadowplay');
            return [ok,live.current.text===before,cv?.width,cv?.height,cv?.toDataURL('image/png')];
        }""")
        assert all(poster[:4]),poster[:4]
        # The vermilion chamber must survive canvas-to-poster capture (not blank/beige).
        pixel=pg.evaluate('''async url=>{const img=new Image();img.src=url;await img.decode();
          const c=document.createElement('canvas');c.width=1;c.height=1;const ctx=c.getContext('2d');
          ctx.drawImage(img,18,18,1,1,0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];}''',poster[4])
        assert pixel[0]>pixel[1]*1.5,pixel
        if ART: (Path(ART)/'poster.png').write_bytes(base64.b64decode(poster[4].split(',')[1]))

        exp_poster=pg.evaluate('''async()=>{const m=await import('/src/app/304-lyric-poster.js');
            const live=mainVisManager.activeInstance;
            const out=[];
            for(const [idx,scene] of [[6,'lantern'],[8,'shoal'],[10,'bridge'],[12,'snow']]){
                const undo=live.stageForPoster(idx);
                const snapUrl=live.renderer?.snapshotDataUrl()||'';
                out.push(live.scene===scene && snapUrl.startsWith('data:image/png'));
                undo();
            }
            const cv=await m.captureView(1,8,'shadowplay');
            return [...out,cv.width,cv.height,live.current?.source===0];
        }''')
        assert all(exp_poster),exp_poster

        preview=pg.evaluate("""async()=>{
            const {PreviewEngine}=await import('/src/core/previewEngine.js');
            const host=document.createElement('div');host.style.cssText='position:fixed;left:0;top:0;width:360px;height:220px';
            document.body.append(host);const pe=new PreviewEngine(host,appSettings);
            try { await pe.init(); pe.setMode('shadowplay');
              for(let i=0;i<40&&!pe.visManager.activeInstance;i++)await new Promise(r=>setTimeout(r,50));
              const v=pe.visManager.activeInstance; v.setLyrics(lyrics);v.update(6.1);
              return [v.scene,v.current.text,v.viewContainer.clientWidth];
            } finally{pe.visManager.destroy();pe.destroy();host.remove();}
        }""")
        assert preview[0]=='ferry' and preview[1]==sample[1]['original'] and preview[2]>0,preview

        phrases=pg.evaluate("""()=>{
            const v=mainVisManager.activeInstance,original='雁过青山，春又来';
            const words=['雁过','青山','春又','来'].map((text,i)=>({text,start:i*600,end:(i+1)*600}));
            const previous=v.settings.fontFamily;
            v.applySettings({fontFamily:'Georgia'});
            v.setLyrics([{original,start:0,end:4000,words}]);
            v.update(1.5);
            const parts=Array.from(v.original.querySelectorAll('.sp-phrase'),el=>el.textContent);
            const state=[parts,v.original.textContent,v.nodes.map(n=>n.light),
                v.nodes.every(n=>getComputedStyle(n.e).fontFamily===getComputedStyle(v.original).fontFamily),
                v.copy.scrollWidth<=v.copy.clientWidth+1];
            const lights=()=>v.nodes.map(n=>n.e.dataset.light);
            state.push(lights(), getComputedStyle(v.nodes[2].e).backgroundImage.includes('linear-gradient'));
            v.update(1.86);
            state.push(lights());
            const restore=v.stageForPoster(0);
            state.push(lights());
            restore();
            state.push(lights());
            v.update(1.5);
            state.push(lights());
            v.applySettings({fontFamily:previous || 'default'});
            return state;
        }""")
        lit_states=['sung','sung','lit','waiting']
        release=['sung','sung','fading','lit']
        assert phrases==[['雁过青山，','春又来'],'雁过青山，春又来',[100,100,50,0],True,True,
                         lit_states,True,release,['sung']*4,release,lit_states],phrases

        pg.evaluate("""()=>{window.lyrics=[{original:'潮退了',start:0,end:25000}];mainVisManager.setLyrics(lyrics,{});}""")
        pg.wait_for_function("mainVisManager.activeInstance.current?.text==='潮退了'")
        renderer_kind=pg.locator('.visualizer-stage-shadowplay').get_attribute('data-renderer')
        pg.evaluate("Aria.switchViewMode('lyrics')")
        pg.wait_for_function("()=>{const s=document.querySelector('.player-container .visualizer-stage-shadowplay');return !document.querySelector('.player-container.view-shadowplay') && (!s || getComputedStyle(s).display==='none') && mainVisManager.currentMode===null;}")
        assert not any('shadowplay' in e.lower() for e in errors),errors
        print(json.dumps(dict(result='PASS', renderer=renderer_kind, modes=['bough','ferry','wings']+[a[2] for a in acts], poster=poster[:4],
                              preview=preview, otherPageErrors=errors),ensure_ascii=False))
        browser.close()


if __name__ == '__main__':
    run()
