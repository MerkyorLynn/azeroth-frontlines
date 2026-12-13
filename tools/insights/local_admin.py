#!/usr/bin/env python3
"""Local-only admin UI. Run this checkout's read-only report over SSH, with no remote installation."""
from http.server import HTTPServer
from pathlib import Path
import json
import re
import subprocess
import server

def remote_report(span,user,offset):
    if user and not re.fullmatch('[0-9a-f]{20}',user):raise ValueError
    if not (1<=span<=90 and 0<=offset<=10000000):raise ValueError
    # No shell interpolation of request data. Only a bounded report may be requested.
    source=Path(__file__).with_name('store.py').read_text(encoding='utf-8')
    source+="\nDB=Path('/var/lib/azeroth-frontlines-stats/activity.sqlite3')\n"
    source+="print(json.dumps(report(*%r)))\n" % ([span,user,offset],)
    try:
        output=subprocess.run(['/usr/bin/ssh','-T','-oBatchMode=yes','-oConnectTimeout=5',
            '-oClearAllForwardings=yes','tencent',
             "sudo -n -u afstats /bin/sh -c 'cd /var/lib/azeroth-frontlines-stats && exec /usr/bin/python3 -IB -'" ],
            input=source.encode(),stdout=subprocess.PIPE,timeout=15,check=True).stdout
        return json.loads(output)
    except (subprocess.SubprocessError, OSError, ValueError) as exc:
        raise RuntimeError('Private report unavailable') from exc

class LocalAdmin(server.Handler):
    get_report=staticmethod(remote_report)
    def do_GET(self):
        if self.headers.get('Sec-Fetch-Site')=='cross-site':return self.reply(403)
        super().do_GET()

if __name__=='__main__':
    server.origin='https://dl.merkyorlynn.com'
    with HTTPServer(('127.0.0.1',4176),LocalAdmin) as http:
        http.admin=True
        http.serve_forever()
