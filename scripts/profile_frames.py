"""Foreground rAF inter-arrival timings on a local fixture. --workspace reads local UI preferences.

Example on a Windows 300 Hz display with Playwright installed:
    python scripts/profile_frames.py result.json --workspace --webview2 SDK_DIR \
        --font FONT_FILENAME --cases daily,burst,rapid --populated --check

The daily cases prime all three sources, then click the real source tabs at
800, 230 and 120 ms respectively. Each source contains 60 synthetic tracks
with local cover images. --cdn instead uses 30 tracks per source and unprimed
QQ/Kugou tabs with public NetEase cover URLs from the workspace. Use
--daily-view lattice or --daily-view list to pin a layout for comparisons. The checks
verify the title and animated images in the grid, not just the highlighted tab.
Keep the profile window in front and do not interact with it during capture.
For diagnosis run --trace or --profile separately, as both perturb timing.
The timestamps measure JS callbacks, not the display's presentation times.
"""
import argparse
import base64
import io
import json
import math
import re
import wave
import sys
import socket
import subprocess
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from collections import Counter
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1] / "web"


@contextmanager
def browser_page(pw, sdk):
    if not sdk:
        browser = pw.chromium.launch(channel='msedge', headless=False, args=[
            '--start-maximized', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])
        try:
            yield browser.new_page(no_viewport=True, service_workers='block')
        finally:
            browser.close()
        return

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        host = Path(__file__).with_name('profile_webview.ps1').resolve()
        proc = subprocess.Popen(['powershell.exe', '-NoProfile', '-File', str(host),
                                 tmp, str(port), str(sdk.resolve())],
                                creationflags=subprocess.CREATE_NO_WINDOW)
        endpoint = f'http://127.0.0.1:{port}'
        try:
            for _ in range(80):
                if proc.poll() is not None:
                    raise RuntimeError('WebView2 host exited. Check the SDK directory.')
                try:
                    urllib.request.urlopen(endpoint + '/json/version', timeout=.25).close()
                    break
                except OSError:
                    time.sleep(.15)
            else:
                raise TimeoutError('WebView2 failed to start')
            browser = pw.chromium.connect_over_cdp(endpoint)
            try:
                yield browser.contexts[0].pages[0]
            finally:
                browser.close()
        finally:
            Path(tmp, 'end').touch()
            proc.wait(timeout=8)


class Static(SimpleHTTPRequestHandler):
    extensions_map = {'.js':'text/javascript','.mjs':'text/javascript'}

    def __init__(self,*args):
        super().__init__(*args,directory=str(WEB))

    def log_message(self,*args):
        pass

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass  # Chromium cancels in-flight thumbnails on a new selection.


class LocalServer(ThreadingHTTPServer):
    request_queue_size=128
SAMPLE = r"""async ([name,ms])=>{
 const ts=[],actions=[],waves=[],reveals=[];
 const daily = ['daily','burst','rapid'].includes(name);
 const view=daily?document.querySelector('#rankList')?.dataset.songViewMode:null;
 const row=view==='list';
 const coverSelector=row?'#rankList > .result-item img.result-cover':'#rankList .pl-song-sleeve-card:not([hidden]) img.pl-art-img';
 const titleSelector=row?'#rankList > .result-item .result-title':'#rankList .pl-song-sleeve-card .pl-sleeve-title';
 const spacing = name==='rapid'?120:name==='burst'?230:800;
 const count = name==='rapid'?36:name==='burst'?18:6;
 const sources = ['qq','kugou','netease'];
 let i=0;
 const modes={switch:['cover','lyrics','wordcloud','lyrics','cover','lyrics'],
 tabs:['home','localMusic','favorites','settings','home','stage']};
 const observed=[];
 if(daily) performance.clearResourceTimings();
 await new Promise((done,reject)=>{
   function tick(){
     const now=performance.now();ts.push(now);
     if(i>observed.length && now-ts[0]-actions[i-1][1]>=(daily?Math.min(spacing-30,110):450)){
       if(daily){
         waves.push(document.querySelectorAll('#rankList .aria-ink-underlay').length);
         reveals.push(document.querySelectorAll(coverSelector+'[data-aria-ink=reveal]').length);
       }
       observed.push(daily?document.querySelector(titleSelector)?.textContent.split(' ')[0]:
         name==='tabs'?Aria.workspaceHub.router.snapshot().activeKey:
         name==='switch'?Aria.getCurrentViewMode():window.currentTrackIndex);
     }
     if(now-ts[0]>=ms){done();return}
     try {
     if(now-ts[0] >= i*spacing+200 && i<count && (daily||modes[name]||name==='track')){
       const step=daily?sources[i%3]:modes[name]?.[i]??((i+1)%2);
       if(daily)document.querySelector('#rankTabs [data-daily="'+step+'"]').click();
       if(name==='switch')Aria.switchViewMode(step);
       if(name==='tabs')Aria.workspaceHub.openRoute(step);
       if(name==='track')window.testSong(step);
       actions.push([step,now-ts[0],performance.now()-now]);i++;
     }
     } catch(e){reject(e);return}
     requestAnimationFrame(tick);
   }
   requestAnimationFrame(tick)
 });
 // 在采样结束后汇总，避免在逐帧路径读布局。只保留时间，不记录封面地址。
 const coverTimings=daily?performance.getEntriesByType('resource')
   .filter(e=>e.initiatorType==='img' && /^https:\/\/p[0-9]+\.music\.126\.net\//.test(e.name)
     && e.startTime>=ts[0] && e.responseEnd<=ts.at(-1))
   .map(e=>[e.startTime-ts[0],e.responseEnd-ts[0]]):[];
 const finalCovers=daily?[...document.querySelectorAll(coverSelector)]
   .slice(0,20).filter(img=>img.complete && img.naturalWidth>1 && img.currentSrc===img.src).length:0;
 return {ts,actions,observed,waves,reveals,coverTimings,finalCovers,view,visibility:document.visibilityState,focus:document.hasFocus(),mode:Aria?.getCurrentViewMode?.(),time:document.querySelector('#audioPlayer')?.currentTime,
 active:document.querySelectorAll('#lyricsScroll .line.active').length};
}"""
SETUP = """async data=>{
 const {renderLyrics}=await import('./src/app/20-lyrics-render.js');
 const {loadTrack}=await import('./src/app/95-track-loading.js');
 const url=()=>URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'audio/wav'}));
 window.playlist=[0,1].map(i=>({title:'Fixture '+i,artist:'Test',url:url()}));
 window.testSong=i=>{
   loadTrack(i);
   window.lyrics=Array.from({length:80},(_,k)=>{
     const start=k*1600,original='歌词逐字渲染与时间测试'+i+k;
     return {start,end:start+1500,original,words:Array.from(original,(text,j)=>({
       start:start+j*110,end:start+j*110+109,text}))};
   });
   renderLyrics(window.lyrics);
 };
 testSong(0);
}"""


def stats(ts):
    """Use actual callback spacing, including stalls. Low = reciprocal of slowest 1% mean."""
    dt = sorted(b-a for a,b in zip(ts,ts[1:]))
    n = len(dt)
    tail = dt[-math.ceil(n/100):]
    return dict(frames=n, fps=round(1000*n/sum(dt),1), low=round(1000*len(tail)/sum(tail),1),
                p50=round(dt[n//2],2), p99=round(dt[math.ceil(.99*n)-1],2),
                worst=round(dt[-1],2), over5=sum(v>5 for v in dt))


def daily_adapter(remote=()):
    """Replace only remote daily data. Keep Aria's event, cache, ranking and animation paths."""
    covers = sorted('/' + p.relative_to(WEB).as_posix()
                    for p in (WEB / 'src/img/modes/previews').glob('*.webp'))
    if not covers:
        raise RuntimeError('Missing local mode previews')
    adapter = (WEB / 'src/app/selfhost-runtime.js').read_text(encoding='utf8')
    fake = """export async function dayRecommend(source) {
      const urls = COVERS;
      await window.fixtureDailyGate?.(source);
      return {ok:true,list:Array.from({length:60},(_,i)=>({
        source, id:source+i, name:source+' 测试曲目 '+i, singer:'Artist '+i, interval:210,
        cover:location.origin+urls[(i+source.length)%urls.length]+'?fixture='+source+i
      }))};
    }""".replace('COVERS', json.dumps(covers))
    if remote:
        fake = fake.replace('length:60', 'length:30').replace(
            "location.origin+urls[(i+source.length)%urls.length]+'?fixture='+source+i",
            json.dumps(remote) + "[['netease','qq','kugou'].indexOf(source)*30+i]")
    signature = 'export async function dayRecommend('
    if adapter.count(signature) != 1:
        raise RuntimeError('The dayRecommend adapter changed')
    return adapter.replace(signature, fake + '\nasync function unusedDaily(')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--cases',default='blank,cover,lyrics,switch,track,tabs')
    parser.add_argument('--profile',action='store_true')
    parser.add_argument('--check', action='store_true',
                        help='Exit nonzero below 300 FPS, below 200 FPS 1%% low or above 5 ms worst')
    parser.add_argument('--trace',action='store_true')
    parser.add_argument('--seconds',type=int,default=5)
    parser.add_argument('--workspace',action='store_true')
    parser.add_argument('--daily-view', choices=['list','lattice'], help='Override only the layout in the isolated profile')
    parser.add_argument('--cdn',action='store_true',help='Cold daily tabs with public NetEase cover URLs from workspace, 30 tracks each')
    parser.add_argument('--populated', action='store_true', help='Add 42 synthetic local tracks and 13 favorites')
    parser.add_argument('--webview2', type=Path, help='Directory containing WebView2 WinForms and Core DLLs and runtimes/win-x64/native')
    parser.add_argument('--font',help='Local file name mapped to the workspace font key')
    args=parser.parse_args()
    cases = args.cases.split(',')
    daily_cases = {'daily', 'burst', 'rapid'}
    if set(cases) - {'blank', 'cover', 'lyrics', 'steady', 'tabs', 'track', 'switch'} - daily_cases:
        parser.error('Unknown case. Use blank,cover,lyrics,steady,tabs,track,switch,daily,burst,rapid')
    if args.seconds < 5:
        parser.error('Allow at least 5 seconds for six actions')
    fixtures={}
    remote = []
    if args.cdn:
        if not args.workspace or not daily_cases.intersection(cases):
            parser.error('--cdn requires --workspace and a daily case')
        raw = (WEB.parent/'user_config.json').read_text(encoding='utf-8-sig')
        paths = re.findall(r'https://p\d+\.music\.126\.net/[\w=-]+/\d+\.jpg',raw)
        remote = [u+'?param=500y500' for u in dict.fromkeys(paths)][:90]
        if len(remote) < 90:
            parser.error('Need 90 distinct public cover images')
    if daily_cases.intersection(cases):
        adapter = daily_adapter(remote)
    if args.workspace:
        sys.path.insert(0,str(WEB.parent))
        import mods_manager
        import local_music_server
        cfg=json.loads((WEB.parent/'user_config.json').read_text(encoding='utf-8-sig'))
        fixtures['/api/config/load']={'settings':{k:cfg['settings'][k] for k in (
            'interface','lyrics','background','modeSettings')},'performance':cfg['performance']}
        fixtures['/api/mods/active-bundle']=mods_manager.get_active_bundle()
        fixtures['/api/font/list']=local_music_server.list_local_fonts()
    if args.populated:
        fixtures['/api/local-music/list'] = [
            dict(id=str(i), title=f'Track {i}', artist='Fixture', album=f'Album {i}',
                 duration=187000, audioUrl=f'/api/local-music/play/{i}') for i in range(42)]
        fixtures.setdefault('/api/config/load', {})['favorites'] = [
            dict(id=str(i), title=f'Favorite {i}', artist='Fixture', source='netease') for i in range(13)]
    results={'workload':dict(populated=args.populated, workspace=args.workspace, seconds=args.seconds,
                             webview2=bool(args.webview2), trace=args.trace, profile=args.profile, cdn=args.cdn)}
    buf=io.BytesIO()
    with wave.open(buf,'wb') as w:
        w.setparams((1,2,16000,0,'NONE','NONE'))
        w.writeframes(bytes(16000*2*120))
    network = Counter()
    allowed_covers = {url.split('?')[0] + f'?param={n}y{n}' for url in remote for n in (160, 320, 400, 500)}
    def route(r):
        u=urlsplit(r.request.url)
        if r.request.url in allowed_covers and r.request.resource_type=='image' and r.request.method=='GET':
            network['requests'] += 1
            network[u.query] += 1
            return r.continue_()
        if not r.request.url.startswith(ORIGIN+'/'):
            return r.abort()
        if daily_cases.intersection(cases) and u.path=='/src/app/selfhost-runtime.js':
            return r.fulfill(body=adapter,content_type='text/javascript')
        if u.path=='/api/remote/cmd':
            return r.fulfill(status=404,body='')
        if u.path in fixtures:
            return r.fulfill(json=fixtures[u.path])
        if u.path.startswith(('/api/', '/proxy')) or r.request.method!='GET':
            return r.fulfill(json=[] if u.path=='/api/local-music/list' else {})
        return r.continue_()
    with LocalServer(('127.0.0.1',0),Static) as server, sync_playwright() as pw, browser_page(pw, args.webview2) as p:
        Thread(target=server.serve_forever,daemon=True).start()
        ORIGIN=f'http://localhost:{server.server_port}'
        if args.workspace:
            settings=fixtures['/api/config/load']['settings']
            p.add_init_script("localStorage.setItem('lyrics_player_settings',"+json.dumps(json.dumps(settings))+")")
            if args.font:
                font=next(f for f in fixtures['/api/font/list'] if f['fileName']==args.font)
                key=settings['interface']['fontFamily']
                meta=[dict(font,key=key,family='CustomFont_'+key,label=font['name'])]
                p.add_init_script("localStorage.setItem('aria_custom_fonts_meta_v1',"+json.dumps(json.dumps(meta))+")")
        p.route('**/*',route)
        def response(resp):
            if resp.url in allowed_covers:
                network[str(resp.status)] += 1
        p.on('response',response)
        p.on('pageerror',lambda e: print('error',str(e)[:160]))
        p.add_init_script("""localStorage.setItem('aria_oobe_done','1');
        localStorage.setItem('lyrics_player_performance',JSON.stringify({profile:'high',manuallyConfigured:true}));
        document.addEventListener('readystatechange',()=>document.documentElement.classList.add('aria-desktop'),{once:true})""")
        c=p.context.new_cdp_session(p)
        c.send('Performance.enable')
        def metrics():
            return {v['name']:v['value'] for v in c.send('Performance.getMetrics')['metrics']}
        def run(name):
            p.bring_to_front()
            if args.trace:
                c.send('Tracing.start',{'categories':'devtools.timeline,blink.user_timing,v8,cc,gpu'})
            if args.profile:
                c.send('Profiler.enable')
                c.send('Profiler.setSamplingInterval',{'interval':300})
                c.send('Profiler.start')
            before=metrics()
            network.clear()
            res=p.evaluate(SAMPLE,[name,1000*args.seconds])
            after=metrics()
            if args.trace:
                events=[]
                def receive(batch):
                    events.extend(batch['value'])
                c.on('Tracing.dataCollected', receive)
                with p.expect_event('console',predicate=lambda m:m.text=='trace-complete'):
                    c.once('Tracing.tracingComplete',lambda _:p.evaluate("console.log('trace-complete')"))
                    c.send('Tracing.end')
                c.remove_listener('Tracing.dataCollected',receive)
                entries=[(round(e['dur']/1000,2),e['name'],e['tid'],e['ts']) for e in events if e.get('dur',0)>1500]
                print(sorted(entries,reverse=True)[:12])
                res['trace']=entries
                res['calls']=[(round(e['dur']/1000,2), e['ts'], e['args']['data'].get('functionName'), e['args']['data'].get('url','').split('/')[-1],e['args']['data'].get('lineNumber')) for e in events if e['name']=='FunctionCall' and e.get('dur',0)>1000 and 'data' in e.get('args',{})]
            if args.profile:
                profile=c.send('Profiler.stop')['profile']
                nodes={n['id']:n['callFrame'] for n in profile['nodes']}
                hot=Counter()
                for sid,us in zip(profile['samples'],profile['timeDeltas']):
                    f=nodes[sid]
                    hot[(f['functionName'] or '?')+'@'+f['url'].split('/')[-1]+':'+str(f['lineNumber']+1)]+=round(us/1000,2)
                print([(k,round(t)) for k,t in hot.most_common(12)])
                res['hot']=hot
            res['metrics']={k:round(1000*(after[k]-before[k])) for k in ['LayoutDuration','RecalcStyleDuration','ScriptDuration','TaskDuration']}
            res['stats']=stats(res['ts'])
            if args.cdn:
                res['network']=dict(network)
                print('CDN',res['network'])
                if name in daily_cases and len(res['actions']) >= 3:
                    # Include the interval from each click through the callback of the next click.
                    ts = res['ts']
                    first, third = (next(i for i,t in enumerate(ts) if t-ts[0] >= res['actions'][j][1])
                                    for j in (0, 2))
                    res['firstTwoSwitches'] = stats(ts[first:third+1])
                    if third + 1 < len(ts):
                        res['repeatSwitches'] = stats(ts[third:])
                    print('First two',res['firstTwoSwitches'],'Repeat',res.get('repeatSwitches'))
            if name in ('tabs','track','switch') or name in daily_cases:
                expected = {'rapid': 36, 'burst': 18}.get(name, 6)
                res['verified'] = len(res['actions']) == expected and res['observed'] == [a[0] for a in res['actions']]
                if name in daily_cases:
                    print('Animated layers',res['waves'])
                    if args.daily_view:
                        res['verified'] &= res['view'] == args.daily_view
                    if args.cdn:
                        res['verified'] &= network['200'] > 0 and any(res['reveals']) and bool(res['coverTimings'])
                        res['verified'] &= all(res['waves']) and res['finalCovers'] == 20
                        if res['coverTimings']:
                            # 取首个切源点击至最后一张图返回后 600ms，包含波纹与收尾。
                            ts = res['ts']
                            stop = max(t[1] for t in res['coverTimings']) + 600
                            start = res['actions'][0][1] if res['actions'] else 0
                            end = next((i+1 for i,t in enumerate(ts) if t-ts[0] >= stop), len(ts))
                            window = [t for t in ts[:end] if start <= t-ts[0]]
                            if len(window) > 1:
                                res['networkWindow'] = stats(window)
                                print('CDN through animation', res['networkWindow'])
                    else:
                        res['verified'] &= all(n > 0 for n in res['waves'] + res['reveals'])
                        res['verified'] &= res['finalCovers'] == 20
                if not res['verified']:
                    print('Action mismatch', name, res['observed'])
            results[name]=res
            print(name,res['stats'],res['metrics'],res.get('mode'),res.get('time'),res.get('active'),[round(a[2],1) for a in res['actions']],flush=True)
            args.output.write_text(json.dumps(results,ensure_ascii=False),encoding='utf8')
        p.bring_to_front()
        p.wait_for_timeout(800)
        if 'blank' in cases:
            p.evaluate('window.Aria={}')
            run('blank')
        p.goto(ORIGIN+'/index.html',wait_until='domcontentloaded')
        print(p.evaluate('()=>[location.href,typeof window.Aria,typeof window.Aria?.switchViewMode,typeof window.Aria?.workspaceHub]'))
        p.wait_for_function('!!(window.Aria?.workspaceHub && Aria.switchViewMode)',timeout=12000)
        p.wait_for_timeout(4000)
        p.evaluate(SETUP,base64.b64encode(buf.getvalue()).decode())
        p.wait_for_function("document.querySelector('#audioPlayer').currentTime>0.1",timeout=8000)
        p.evaluate('document.fonts.ready.then(()=>true)')
        results['environment']=p.evaluate("""()=>{const gl=document.createElement('canvas').getContext('webgl2',{powerPreference:'high-performance'});
        return [innerWidth,innerHeight,devicePixelRatio,gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        document.body.className,appSettings.lyrics.blurLevel,document.documentElement.dataset.ariaModId,
        appSettings.interface.vfxIntensity,appSettings.interface.perfDebugHud,
        getComputedStyle(document.querySelector('#lyricsScroll .lrc-original')).fontFamily]}""")
        print(results['environment'])
        for name in cases:
            if name=='blank':
                continue
            if name in daily_cases:
                if args.daily_view:
                    p.evaluate("""viewStyle=>localStorage.setItem('aria_song_gallery_prefs_v1',
                        JSON.stringify({...JSON.parse(localStorage.getItem('aria_song_gallery_prefs_v1')||'{}'),viewStyle}))""",args.daily_view)
                p.evaluate("()=>{Aria.switchViewMode('lyrics');Aria.workspaceHub.openRoute('daily')}")
                for source in (('netease',) if args.cdn else ('netease','qq','kugou','netease')):
                    p.wait_for_selector(f'#rankTabs [data-daily="{source}"]')
                    p.evaluate("s=>document.querySelector('#rankTabs [data-daily='+s+']').click()", source)
                    p.wait_for_function("s=>document.querySelector('#rankList')._rankSongs?.[0]?.source===s",arg=source,timeout=5000)
                    p.wait_for_timeout(600)
                print(p.evaluate("""()=>[document.querySelector('#rankList').dataset.songViewMode,
                    document.querySelectorAll('#rankList > .result-item').length,
                    document.querySelectorAll('#rankList .pl-song-sleeve-card img.pl-art-img').length]"""))
            else:
                p.evaluate("m=>{Aria.switchViewMode(m)}",'lyrics' if name in ('switch','track','tabs','steady') else name)
            p.wait_for_timeout(1000)
            run(name)
        server.shutdown()
        if any(r.get('verified') is False for r in results.values() if isinstance(r,dict)):
            raise SystemExit('Incomplete workload, check observed actions')
        if args.check:
            failed = []
            for case in cases:
                if case == 'blank':
                    continue
                data = results[case]
                s = data['stats']
                if (data['visibility'] != 'visible' or s['fps'] < 300 or s['low'] < 200 or s['worst'] > 5
                        or data.get('networkWindow', s)['low'] < 200):
                    failed.append(case)
            if failed:
                raise SystemExit('Frame budget missed: ' + ', '.join(failed))


if __name__=='__main__':
    main()
