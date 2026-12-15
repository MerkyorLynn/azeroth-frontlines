#!/usr/bin/env python3
"""Local-only admin UI. Run this checkout's read-only report over SSH, with no remote installation."""
from http.server import HTTPServer
from pathlib import Path
import json
import re
import os
import subprocess
import server

def remote_report(span,user,offset):
    if user and not re.fullmatch('[0-9a-f]{20}',user):raise ValueError
    if not (1<=span<=90 and 0<=offset<=10000000):raise ValueError
    # No shell interpolation of request data. Only a bounded report may be requested.
    host=os.environ['AF_SSH_HOST']
    state=os.environ['AF_STATE']
    if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.@-]*',host) or not Path(state).is_absolute():
        raise ValueError("Invalid AF_SSH_HOST or AF_STATE")
    source="import os\nos.environ['AF_STATE']=%r\n" % state
    source+=Path(__file__).with_name('store.py').read_text(encoding='utf-8')
    source+="\n"
    source+="print(json.dumps(report(*%r)))\n" % ([span,user,offset],)
    try:
        output=subprocess.run(['ssh','-T','-oBatchMode=yes','-oConnectTimeout=5',
            '-oClearAllForwardings=yes',host,'sudo -n -u afstats python3 -IB -'],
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
    if not server.origin or not all(os.getenv(key) for key in ('AF_SSH_HOST','AF_STATE')):
        raise SystemExit('Set AF_SSH_HOST, AF_STATE and AF_STATS_ORIGIN')
    with HTTPServer(('127.0.0.1',4176),LocalAdmin) as http:
        http.admin=True
        http.serve_forever()
