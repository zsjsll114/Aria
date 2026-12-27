"""Pure-stdlib semver parsing and SHA-256 installer digest helpers."""
import hashlib
import re


def _semver(version):
    match = re.fullmatch(r'[vV]?(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?', version, re.ASCII)
    if not match:
        raise ValueError('invalid version')
    pre = match[4]
    # A final release sorts above any prerelease. Numeric identifiers sort before text.
    identifiers = tuple((0, int(p)) if p.isdigit() else (1, p) for p in (pre or '').split('.'))
    return (int(match[1]), int(match[2]), int(match[3]), pre is None, identifiers)


def _installer_digest(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as source:
        for chunk in iter(lambda: source.read(256 * 1024), b''):
            digest.update(chunk)
    return 'sha256:' + digest.hexdigest()
