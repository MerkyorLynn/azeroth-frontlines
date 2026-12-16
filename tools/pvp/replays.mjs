// Use the host SQLite on Node 20. One long-lived worker, never block the 60 Hz loop.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {deflateRawSync,inflateRawSync} from 'node:zlib';

const worker=`
import sys, sqlite3, json, base64
db=sqlite3.connect(sys.argv[1])
db.execute('CREATE TABLE IF NOT EXISTS replays (id TEXT UNIQUE NOT NULL,data BLOB NOT NULL CHECK(length(data)<16384))')
for line in sys.stdin:
 try:
  key,data=json.loads(line)
  if data:
   with db:
    db.execute('INSERT INTO replays VALUES (?,?)',(key,base64.b64decode(data)))
    db.execute('DELETE FROM replays WHERE rowid <= (SELECT rowid FROM replays ORDER BY rowid DESC LIMIT 1 OFFSET 2000)')
   print('ok')
  else:
   row=db.execute('SELECT data FROM replays WHERE id=?',(key,)).fetchone()
   print(base64.b64encode(row[0]).decode() if row else '-')
 except Exception:
  print('error')
`;

export function archive(path) {
  const child=spawn('python3',['-I','-u','-c',worker,path],{stdio:['pipe','pipe','inherit']});
  const pending=[];
  createInterface({input:child.stdout}).on('line',line=>pending.shift()?.(line));
  child.on('exit',()=>process.exit(1));
  const request=(id,data)=>new Promise((resolve,reject)=>{
    if(pending.length>=96||(!data&&pending.length>=32))return reject(Error('archive busy'));
    pending.push(line=>line==='error'?reject(Error('SQLite error')):resolve(line));
    child.stdin.write(JSON.stringify([id,data])+'\n');
  });
  return {
    async save(id,r){
      const bytes=deflateRawSync(JSON.stringify(r));
      if(bytes.length>=16384)throw Error('replay limit');
      await request(id,bytes.toString('base64'));
      return bytes.length;
    },
    async load(id){
      const line=await request(id,null);
      return line==='-'?null:JSON.parse(inflateRawSync(Buffer.from(line,'base64'),{maxOutputLength:262144}));
    }
  };
}
