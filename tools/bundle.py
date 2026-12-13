"""Create and read back the source, web and self-contained Mac distributions."""

import hashlib
import json
from pathlib import Path
import sys
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def collect(folder):
    return [
        path for path in sorted(Path(folder).rglob('*'))
        if path.is_file() and path.name != '.DS_Store' and not path.is_symlink()
        and '__pycache__' not in path.parts and path.suffix not in {'.pyc', '.pyo'}
    ]


def package(dest, name, root, items):
    output = dest / name
    rows = []
    with zipfile.ZipFile(output, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
        for path in items:
            if path.is_symlink():
                raise ValueError(str(path))
            archive.write(path, str(path.relative_to(root)))
    with zipfile.ZipFile(output) as archive:
        assert len(archive.namelist()) == len(items) == len(set(archive.namelist()))
        for path in items:
            key = str(path.relative_to(root))
            data = archive.read(key)
            assert data == path.read_bytes(), key
            rows.append([key, len(data), digest(data)])
    print(name, len(rows), output.stat().st_size, digest(output.read_bytes()), flush=True)
    (dest / 'evidence' / (name + '.json')).write_text(json.dumps(rows, indent=2))
    return output


def main(dest):
    if dest.is_relative_to(Path.cwd().resolve()):
        sys.exit('请在项目目录之外生成压缩包。')
    if not Path('dist/index.html').is_file():
        sys.exit('请先运行 npm run build。')
    if not __debug__:
        sys.exit('请启用 Python 断言进行回读校验。')
    mac = dest / '双桥演武-Mac.zip'
    guide = dest / 'TRIAL.md'
    launcher = dest / '启动双桥试玩.command'
    names = ['azeroth-frontlines-src.zip', 'azeroth-frontlines-web-dist.zip']
    outputs = [mac, guide, launcher] + [dest / name for name in names]
    outputs += [dest / 'evidence' / (name + '.json') for name in names]
    if any(path.exists() or path.is_symlink() for path in outputs):
        sys.exit('目标文件已存在，请换一个新目录。')
    (dest / 'evidence').mkdir(parents=True, exist_ok=True)
    files = [Path(name) for name in (
        '.gitignore', 'AGENTS.md', 'CODEX_HANDOFF.md', 'TRIAL.md', 'index.html',
        'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
    )]
    files += collect('src') + collect('public') + collect('tools')
    package(dest, names[0], '.', files)
    web = package(dest, names[1], 'dist', collect('dist'))
    template = Path('tools/play.command.in').read_text()
    assert template.count('__WEB_SHA256__') == 1
    with launcher.open('x') as f:
        f.write(template.replace('__WEB_SHA256__', digest(web.read_bytes())))
    launcher.chmod(0o755)
    with guide.open('xb') as f:
        f.write(Path('TRIAL.md').read_bytes())
    with zipfile.ZipFile(mac, 'x', compression=zipfile.ZIP_STORED) as archive:
        for item in [guide, launcher, web]:
            archive.write(item, '双桥演武/' + item.name)
    with zipfile.ZipFile(mac) as archive:
        assert len(archive.namelist()) == 3
        assert (archive.getinfo('双桥演武/' + launcher.name).external_attr >> 16) & 0o111
        for item in [guide, launcher, web]:
            assert archive.read('双桥演武/' + item.name) == item.read_bytes()
    print(mac.name, mac.stat().st_size, digest(mac.read_bytes()), flush=True)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('用法  python3 tools/bundle.py 输出目录')
    main(Path(sys.argv[1]).resolve())
