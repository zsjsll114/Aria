"""Pure-stdlib GitHub release check and resumable installer updater."""
import http.client
import json
import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import addons_manager
import port_utils
from backend.http.validation import _DEVICE, _local_child
from backend.updater.helpers import _installer_digest, _semver


def fetch_latest_release(*, open_http, current_version, update_headers):
    repo = addons_manager.GH_REPO
    url = f'https://api.github.com/repos/{repo}/releases/latest'
    try:
        with open_http(urllib.request.Request(url, headers=update_headers), timeout=10) as resp:
            release = json.loads(port_utils.read_http_body(resp, 4 * 1024 * 1024))
    except urllib.error.HTTPError as exc:
        if exc.code not in (403, 429):
            raise
        page = f'https://github.com/{repo}/releases/latest'
        with open_http(urllib.request.Request(page, headers=update_headers), timeout=10) as resp:
            tag = urllib.parse.unquote(urllib.parse.urlsplit(resp.geturl()).path.rsplit('/', 1)[-1])
        version = tag.lstrip('vV')
        release = {
            'tag_name': tag,
            'assets': [
                {'name': f'Aria-Setup-{version}-x64.exe'},
                {'name': 'Aria-Portable-Slim.zip'},
            ],
        }

    tag = release['tag_name']
    latest = _semver(tag)
    assets = {}
    digest = ''
    for entry in release.get('assets') or []:
        name = entry.get('name', '')
        if not re.fullmatch(r'[\w.+ -]+', name) or _DEVICE.match(name):
            continue
        lower = name.lower()
        if lower.endswith('.exe'):
            key = 'setupExe'
            preferred = lower.startswith('aria-setup-')
        elif lower.endswith('.zip') and 'portable' in lower:
            key = 'portableSlim'
            preferred = 'slim' in lower.split('portable', 1)[1]
        else:
            continue
        if key in assets and not preferred:
            continue
        if key == 'setupExe':
            digest = entry.get('digest') or ''
        assets[key] = {
            'name': name,
            'sizeBytes': max(0, int(entry.get('size') or 0)),
            'urls': addons_manager._gh_release_urls(urllib.parse.quote(name)),
        }
    return ({
        'ok': True,
        'currentVersion': current_version,
        'latestVersion': tag.lstrip('vV'),
        'hasUpdate': latest > _semver(current_version),
        'releaseUrl': f'https://github.com/{repo}/releases/tag/{tag}',
        'publishedAt': release.get('published_at') or '',
        'notes': release.get('body') or '',
        'assets': assets,
    }, digest)


class ReleaseUpdater:
    """Release metadata and download state have independent locks so polling never waits for GitHub."""

    def __init__(
        self,
        directory,
        *,
        current_version,
        update_headers,
        open_http,
        monotonic_fn=time.monotonic,
        latest_release_fn=None,
        min_bytes_fn=lambda: 1024 * 1024,
    ):
        self.directory = directory
        self._current_version = current_version
        self._update_headers = update_headers
        self._open_http = open_http
        self._monotonic = monotonic_fn
        self._latest_release_fn = latest_release_fn or (
            lambda: fetch_latest_release(
                open_http=self._open_http,
                current_version=self._current_version,
                update_headers=self._update_headers,
            )
        )
        self._min_bytes_fn = min_bytes_fn
        self._check_lock = threading.Lock()
        self._cached = None
        self._expires = 0
        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._state = dict(
            status='idle', progress=0.0, downloaded=0, total=0, speedBps=0,
            mirror='', fileName='', version='', error='',
        )
        self._ready_digest = ''

    def status(self):
        with self._lock:
            return {'ok': True, 'currentVersion': self._current_version, 'download': self._state.copy()}

    def _release(self, force=False):
        with self._check_lock:
            if force or self._cached is None or self._monotonic() >= self._expires:
                self._cached = self._latest_release_fn()
                self._expires = self._monotonic() + 900
            return self._cached

    def check(self, force=False):
        try:
            data, _ = self._release(force)
        except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, AttributeError):
            return {**self.status(), 'ok': False, 'hasUpdate': False, 'error': 'Release check failed'}
        return {**data, 'download': self.status()['download']}

    def _path(self, name):
        if os.path.normcase(os.path.realpath(self.directory)) != os.path.normcase(os.path.abspath(self.directory)):
            raise ValueError('linked update directory')
        return _local_child(self.directory, name)

    def download(self):
        with self._lock:
            if self._state['status'] == 'downloading':
                return {'ok': True, 'status': 'downloading', 'download': self._state.copy()}
        try:
            release, digest = self._release()
            asset = release['assets']['setupExe']
        except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, AttributeError):
            return {'ok': False, 'err': 'Installer unavailable'}
        version = release['latestVersion']
        name = asset['name']
        with self._lock:
            state = self._state
            ready = (
                state['status'] == 'ready'
                and state['version'] == version
                and state['fileName'] == name
                and os.path.isfile(os.path.join(self.directory, name))
                and (not digest or digest == self._ready_digest)
            )
            if not ready and state['status'] != 'downloading':
                self._cancel.clear()
                state.update(
                    status='downloading', version=version, fileName=name, mirror='',
                    total=asset['sizeBytes'], downloaded=0, progress=0.0, speedBps=0, error='',
                )
                worker = threading.Thread(
                    target=self._worker, args=(asset, digest), daemon=True, name='aria-update',
                )
                try:
                    worker.start()
                except RuntimeError:
                    state.update(status='error', error='Cannot start download')
                    return {'ok': False, 'err': state['error']}
            return {'ok': True, 'status': state['status'], 'download': state.copy()}

    def cancel(self):
        with self._lock:
            if self._state['status'] == 'downloading':
                self._cancel.set()
        return {'ok': True}

    def _transfer(self, url, part, expected):
        offset = os.path.getsize(part) if os.path.isfile(part) else 0
        if expected and offset >= expected:
            offset = 0
        headers = dict(self._update_headers)
        if offset:
            headers['Range'] = f'bytes={offset}-'
        with self._lock:
            self._state.update(mirror=urllib.parse.urlsplit(url).hostname, speedBps=0)
        with self._open_http(urllib.request.Request(url, headers=headers), timeout=15) as resp:
            length = port_utils.content_length(resp.headers)
            if resp.status == 206:
                match = re.fullmatch(r'bytes (\d+)-(\d+)/(\d+)', resp.headers.get('Content-Range', ''))
                if not match or int(match[1]) != offset or int(match[2]) + 1 != int(match[3]):
                    raise ValueError('invalid range')
                total = int(match[3])
                if length is not None and length + offset != total:
                    raise ValueError('invalid length')
            elif resp.status == 200:
                offset = 0  # Range ignored: replace rather than append.
                total = length if length is not None else expected
            else:
                raise ValueError('unexpected response')
            if (not 0 < total <= 1024 ** 3 or (expected and total != expected)
                    or 'text/html' in resp.headers.get('Content-Type', '').lower()):
                raise ValueError('invalid installer response')
            start = self._monotonic()
            count = offset
            with open(part, 'ab' if offset else 'wb') as out:
                while not self._cancel.is_set():
                    chunk = resp.read(128 * 1024)
                    if not chunk:
                        break
                    count += len(chunk)
                    if count > total:
                        raise ValueError('oversized installer')
                    out.write(chunk)
                    speed = int((count - offset) / max(0.05, self._monotonic() - start))
                    with self._lock:
                        self._state.update(
                            progress=count / total, downloaded=count, total=total, speedBps=speed,
                        )
            if count != total:
                raise ValueError('incomplete installer')
            return total

    def _worker(self, asset, digest):
        try:
            target = self._path(asset['name'])
            part = self._path(asset['name'] + '.part')
            os.makedirs(self.directory, exist_ok=True)
            if os.path.exists(part) and (not os.path.isfile(part) or os.stat(part).st_nlink != 1):
                raise ValueError('invalid partial file')
            for url in asset['urls']:
                if self._cancel.is_set():
                    break
                try:
                    total = self._transfer(url, part, asset['sizeBytes'])
                    actual = _installer_digest(part)
                    if digest and digest != actual:
                        os.remove(part)
                        continue
                    with self._lock:
                        if self._cancel.is_set():
                            break
                        os.replace(part, target)
                        self._ready_digest = actual
                        self._state.update(
                            status='ready', progress=1.0, speedBps=0, downloaded=total, total=total,
                        )
                    return
                except (OSError, ValueError, http.client.HTTPException):
                    continue
        except (OSError, ValueError):
            pass  # Report a sanitized error below, never a signed URL or local path.
        with self._lock:
            if self._cancel.is_set():
                self._state.update(status='cancelled', speedBps=0)
            else:
                self._state.update(status='error', speedBps=0, error='Installer download failed')

    def launch(self):
        with self._lock:
            name = self._state['fileName']
            if self._state['status'] != 'ready' or not name.lower().endswith('.exe'):
                return {'ok': False, 'err': 'Installer not ready'}
            try:
                path = self._path(name)
                if (not os.path.isfile(path) or os.path.getsize(path) <= self._min_bytes_fn()
                        or _installer_digest(path) != self._ready_digest):
                    return {'ok': False, 'err': 'Invalid installer'}
                options = {'start_new_session': True}
                if os.name == 'nt':
                    flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
                    if os.environ.get('ARIA_SIDECAR_JOB') == '1':
                        flags |= subprocess.CREATE_BREAKAWAY_FROM_JOB
                    options = {'creationflags': flags}
                subprocess.Popen(
                    [path], cwd=self.directory, stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **options,
                )
            except (OSError, ValueError):
                return {'ok': False, 'err': 'Cannot launch installer'}
            return {'ok': True, 'launched': True, 'fileName': name}
