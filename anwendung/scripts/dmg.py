"""Baut ein macOS-Installationsfenster (DMG) unter Linux.
Aufruf: python dmg.py <LabDraw.app> <Ausgabe.dmg>
Braucht: mkfs.hfsplus (Paket hfsprogs), die Python-Pakete ds_store und mac_alias sowie
hfsplus und dmg aus https://github.com/mozilla/libdmg-hfsplus (Ordner in LIBDMG)."""
import datetime, os, plistlib, shutil, struct, subprocess, sys, tempfile
from ds_store import DSStore
from mac_alias import Alias
from mac_alias.alias import (ALIAS_FIXED_DISK, ALIAS_KIND_FILE, TargetInfo, VolumeInfo)

app, out = map(os.path.abspath, sys.argv[1:3])
build = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build')
tools = os.environ.get('LIBDMG', '')
HFS, DMG = (os.path.join(tools, d, n) if tools else n for d, n in (('hfs', 'hfsplus'), ('dmg', 'dmg')))
NAME, LINK, BG = 'LabDraw', 'Programme', 'hintergrund.tiff'
env = {**os.environ, 'TZ': 'UTC'}
run = lambda *a: subprocess.run(a, check=True, env=env, stdout=subprocess.DEVNULL)

with tempfile.TemporaryDirectory() as tmp:
    img = os.path.join(tmp, 'v.img')
    size = sum(os.lstat(os.path.join(r, f)).st_size + 8192 for r, _, fs in os.walk(app) for f in fs)
    with open(img, 'wb') as f:
        f.truncate((size * 105 // 100 + (24 << 20)) >> 20 << 20)
    run('mkfs.hfsplus', '-v', NAME, img)

    def header():
        with open(img, 'rb') as f:
            f.seek(1024)
            h = f.read(512)
        assert h[:2] in (b'H+', b'HX')
        return struct.unpack('>I', h[16:20])[0], struct.unpack('>I', h[64:68])[0]

    created, cnid = header()          # Erstellungsdatum und nächste freie Datei-Nummer
    created = datetime.datetime(1904, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(seconds=created)
    run(HFS, img, 'mkdir', '/.background')
    run(HFS, img, 'add', os.path.join(build, 'dmg-hintergrund.tiff'), '/.background/' + BG)
    assert header()[1] == cnid + 2

    a = Alias()
    a.volume = VolumeInfo(NAME, created, b'H+', ALIAS_FIXED_DISK, 0, b'\0\0')
    a.volume.posix_path = '/Volumes/' + NAME
    a.target = TargetInfo(ALIAS_KIND_FILE, BG, cnid, cnid + 1, created, b'\0' * 4, b'\0' * 4)
    a.target.folder_name = '.background'
    a.target.posix_path = '/.background/' + BG
    a.target.carbon_path = f'{NAME}:.background:\0{BG}'
    a.target.cnid_path = [cnid]

    stage = os.path.join(tmp, 's')
    os.mkdir(stage)
    subprocess.run(['cp', '-a', app, os.path.join(stage, 'LabDraw.app')], check=True)
    os.symlink('/Applications', os.path.join(stage, LINK))
    shutil.copy(os.path.join(build, 'icon.icns'), os.path.join(stage, '.VolumeIcon.icns'))
    with DSStore.open(os.path.join(stage, '.DS_Store'), 'w+') as d:
        d['.']['vSrn'] = ('long', 1)
        d['.']['bwsp'] = {'ShowStatusBar': False, 'WindowBounds': '{{260, 260}, {640, 428}}', 'ContainerShowSidebar': False,
                          'PreviewPaneVisibility': False, 'SidebarWidth': 180, 'ShowTabView': False, 'ShowToolbar': False,
                          'ShowPathbar': False, 'ShowSidebar': False}
        d['.']['icvp'] = {'viewOptionsVersion': 1, 'backgroundType': 2, 'backgroundImageAlias': a.to_bytes(),
                          'backgroundColorRed': 1.0, 'backgroundColorGreen': 1.0, 'backgroundColorBlue': 1.0,
                          'gridOffsetX': 0.0, 'gridOffsetY': 0.0, 'gridSpacing': 100.0, 'arrangeBy': 'none',
                          'showIconPreview': False, 'showItemInfo': False, 'labelOnBottom': True, 'textSize': 13.0,
                          'iconSize': 128.0, 'scrollPositionX': 0.0, 'scrollPositionY': 0.0}
        d['LabDraw.app']['Iloc'] = (170, 172)
        d[LINK]['Iloc'] = (470, 172)
        for i, n in enumerate(('.background', '.VolumeIcon.icns', '.DS_Store')):   # nur sichtbar, wenn versteckte Dateien an sind
            d[n]['Iloc'] = (170 + 150 * i, 900)
    run(HFS, img, '--symlinks', 'clone_link', 'addall', stage)
    run(HFS, img, 'attr', '/', 'C')
    run('fsck.hfsplus', '-f', '-n', img)
    if os.path.exists(out):
        os.remove(out)
    run(DMG, '-c', 'zlib', '-l', '9', 'build', img, out)
print('fertig:', out)
