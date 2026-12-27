"""Local selfhost vendor fallbacks for QQ and Netease rankings."""
import json
import urllib.parse

import selfhost_service


def _rank_fallback_qq(rid=''):
    """QQ 榜单兜底：走 sansejian/qq-music-api-node（官方域名，免登录）。"""
    try:
        if not rid:
            st, parsed, _ = selfhost_service.proxy_drop_in('qq', 'GET', '/getTopLists')
            if st >= 300 or not isinstance(parsed, dict):
                return b'{}'
            toplists = ((parsed.get('response') or {}).get('data') or {}).get('topList') or []
            group = []
            for t in toplists:
                if not isinstance(t, dict) or not t.get('id'):
                    continue
                pic = t.get('picUrl') or ''
                preview = []
                for s in (t.get('songList') or [])[:3]:
                    if isinstance(s, dict):
                        preview.append({
                            'cover': pic or '',
                            'songname': s.get('songname', ''),
                            'singername': s.get('singername', ''),
                        })
                group.append({
                    'topId': t.get('id'),
                    'title': t.get('topTitle') or '榜单',
                    'cover': pic,
                    'listen': t.get('listenCount') or 0,
                    'song': preview,
                })
            return json.dumps(
                {'code': 0, 'data': {'group': [{'groupName': 'QQ音乐', 'toplist': group}]}},
                ensure_ascii=False,
            ).encode('utf-8')
        st, parsed, _ = selfhost_service.proxy_drop_in(
            'qq', 'GET', f'/getRanks?topId={urllib.parse.quote(rid)}&limit=100&page=0'
        )
        if st >= 300 or not isinstance(parsed, dict):
            return b'{}'
        songs = (((((parsed.get('response') or {}).get('req_1') or {}).get('data') or {}).get('data') or {})
                 .get('song') or [])
        norm = []
        for s in songs:
            if not isinstance(s, dict) or not s.get('songId'):
                continue
            singer = s.get('singerName') or ''
            cover = s.get('cover') or ''
            if not cover and s.get('albumMid'):
                cover = f'https://y.gtimg.cn/music/photo_new/T002R300x300M000{s.get("albumMid")}.jpg'
            norm.append({
                'song': s.get('title') or '',
                'singer': singer,
                'cover': cover,
                'id': str(s.get('songId')),
                'source': 'tencent',
                'mid': s.get('songMid') or s.get('albumMid') or '',
            })
        return json.dumps({'code': 0, 'data': norm}, ensure_ascii=False).encode('utf-8')
    except Exception:
        return b'{}'


def _rank_fallback_ncm(rid=''):
    """网易云榜单兜底：走 NeteaseCloudMusicApi /toplist 与 /playlist/track/all。"""
    try:
        if not rid:
            st, parsed, _ = selfhost_service.proxy_drop_in('netease', 'GET', '/toplist')
            if st >= 300 or not isinstance(parsed, dict):
                return b'{}'
            lst = parsed.get('list') or []
            norm = []
            for t in lst:
                if not isinstance(t, dict) or not t.get('id'):
                    continue
                norm.append({
                    'id': str(t.get('id')),
                    'name': t.get('name') or '榜',
                    'cover': t.get('coverImgUrl') or t.get('coverImgId_str') or '',
                    'songs': None,
                    'meta': t,
                })
            return json.dumps({'code': 0, 'data': {'data': norm}}, ensure_ascii=False).encode('utf-8')
        st2, parsed2, _ = selfhost_service.proxy_drop_in(
            'netease', 'GET', f'/playlist/track/all?id={urllib.parse.quote(rid)}&limit=100'
        )
        tracks = []
        if st2 < 300 and isinstance(parsed2, dict):
            tracks = parsed2.get('songs') or (parsed2.get('playlist') or {}).get('tracks') or []
        return json.dumps({'code': 0, 'data': tracks}, ensure_ascii=False).encode('utf-8')
    except Exception:
        return b'{}'
