#!/usr/bin/env python3
"""Ingest and reporting use distinct Unix sockets. No TCP listener or raw request logs."""
import grp, json, os, socketserver, threading, time, urllib.parse, collections, sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
import store

HERE=Path(__file__).resolve().parent
origin=os.getenv('AF_STATS_ORIGIN') or os.getenv('AF_ORIGIN','')
rates=collections.OrderedDict()
lock=threading.Lock()

class Server(socketserver.ThreadingMixIn,socketserver.UnixStreamServer):
    daemon_threads=True
    request_queue_size=64
    def handle_error(self,*args):
        print('request aborted',file=sys.stderr)

class Handler(BaseHTTPRequestHandler):
    get_report=staticmethod(store.report)
    server_version='Frontlines'
    sys_version=''
    def log_message(self,*args): pass
    def setup(self):
        super().setup()
        self.connection.settimeout(8)
    def reply(self,status,body=b'',mime='application/json; charset=utf-8'):
        if not isinstance(body,bytes):
            body=json.dumps(body,ensure_ascii=False,separators=(',',':')).encode()
        self.send_response(status)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Content-Type',mime)
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src data:; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        if body:self.wfile.write(body)
    def do_POST(self):
        if self.server.admin or self.path!='/events':return self.reply(404)
        if not origin or self.headers.get('Origin')!=origin:return self.reply(403)
        if self.headers.get_content_type()!='application/json':return self.reply(415)
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16384:return self.reply(413)
            data=json.loads(self.rfile.read(size))
            if not isinstance(data,dict):raise ValueError
            u=data.get('u')
            if not isinstance(u,str) or not store.hexid.fullmatch(u):raise ValueError
            with lock:
                stamp=int(time.monotonic()//60)
                window,count=rates.pop(u,(0,0))
                count=1 if stamp!=window else count+1
                rates[u]=stamp,count
                if len(rates)>4096:rates.popitem(last=False)
                if count>120:return self.reply(429)
            store.ingest(data)
        except (TypeError,ValueError,RecursionError):return self.reply(400)
        except Exception:return self.reply(503)
        self.reply(204)
    def do_GET(self):
        if not self.server.admin:return self.reply(404)
        host=self.headers.get('Host','')
        if host.split(':')[0] not in ('localhost','127.0.0.1'):return self.reply(403)
        p=urllib.parse.urlsplit(self.path)
        assets={'/':('dashboard.html','text/html'),'/app.js':('app.js','application/javascript'),
                '/catalog.json':('catalog.json','application/json')}
        if p.path in assets:
            file,mime=assets[p.path]
            return self.reply(200,(HERE/file).read_bytes(),mime+'; charset=utf-8')
        if p.path=='/api/report':
            try:
                q=urllib.parse.parse_qs(p.query,max_num_fields=4)
                span=max(1,min(90,int(q.get('days',['7'])[0])))
                offset=max(0,min(10000000,int(q.get('offset',['0'])[0])))
                result=self.get_report(span,q.get('user',[''])[0],offset)
                result.update(host=origin,span=span)
                return self.reply(200,result)
            except (TypeError, ValueError):return self.reply(400)
            except RuntimeError:return self.reply(503)
        self.reply(404)

def serve(admin):
    sock=store.RUNTIME/('admin.sock' if admin else 'ingest.sock')
    sock.unlink(missing_ok=True)
    srv=Server(str(sock),Handler)
    srv.admin=admin
    os.chmod(sock,0o600)
    group=os.getenv('AF_READ_GROUP' if admin else 'AF_INGEST_GROUP')
    if group:
        os.chown(sock,-1,grp.getgrnam(group).gr_gid)
        os.chmod(sock,0o660)
    return srv

if __name__=='__main__':
    os.umask(0o077)
    if store.ROOT is None:sys.exit('Missing AF_STATE')
    if not origin:sys.exit('Missing AF_STATS_ORIGIN')
    store.init()
    store.RUNTIME.mkdir(exist_ok=True,parents=True)
    admin=serve(True)
    public=serve(False)
    threading.Thread(target=admin.serve_forever,daemon=True).start()
    public.serve_forever()
