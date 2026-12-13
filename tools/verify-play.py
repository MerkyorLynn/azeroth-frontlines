"""Compare parallel GET responses from an isolated Mac launcher to the verified build."""
import concurrent.futures,hashlib,http.client,json,subprocess,sys,random
from pathlib import Path
from urllib.parse import urlsplit,quote

out=Path(sys.argv[1]).resolve()
manifest=json.loads((out/'evidence'/'azeroth-frontlines-web-dist.zip.json').read_text())
service=None
port=int(sys.argv[2]) if len(sys.argv)>2 else 0
if not port:
    service=subprocess.Popen([str(out/'启动双桥试玩.command'),'--test-port','--print-only'],stdout=subprocess.PIPE,text=True)
    for text in service.stdout:
        if 'http://' in text:
            port=urlsplit(text[text.index('http://'):].strip()).port
            break
def read(row):
    path,size,sha=row
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=18)
    try:
        c.request('GET','/'+quote(path))
        r=c.getresponse()
        data=r.read()
        if r.status!=200 or len(data)!=size or hashlib.sha256(data).hexdigest()!=sha:
            return [path,str(r.status),len(data)]
    except Exception as exc:
        return [path,str(exc)[:110]]
    finally:
        c.close()
try:
    assert port
    errors=[]
    for repeat in range(2):
        random.Random(602+repeat).shuffle(manifest)
        with concurrent.futures.ThreadPoolExecutor(12) as threads:
            failed=list(filter(None,threads.map(read,manifest)))
            errors.extend(failed)
            print('round',repeat+1,'files',len(manifest),'errors',len(failed),failed[:2],flush=True)
    print('total',len(manifest)*2,'errors',len(errors),flush=True)
    if errors:sys.exit(1)
finally:
    if service:service.terminate();service.wait(timeout=4)
