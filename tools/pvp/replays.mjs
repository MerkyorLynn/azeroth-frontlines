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

// A practice journal is one JSON header line followed by lossless commands.
// Normal PvP and older journals remain raw-deflated JSON. No AI re-simulation
// is required to replay a match after tactics or the instructor rotation change.
const kinds=['deploy','emote','arrow','surrender','timeout'];
export function encode(record) {
  const plain=()=>deflateRawSync(JSON.stringify(record));
  if(!record.match.instructor)return plain();
  const {log,...meta}=record;
  const header=Buffer.from(JSON.stringify({...meta,codec:1})+'\n');
  const buf=Buffer.alloc(header.length+10*log.length);
  let i=header.copy(buf),prev=0;
  for(const c of log){
    const kind=kinds.indexOf(c.kind);
    if(kind<0 || c.id>255)return plain();
    i=buf.writeUInt16LE(c.tick-prev,i);
    prev=c.tick;
    // Tag: side | short position | kind (3 bits) | slot or emote (3 bits).
    const short=c.kind==='deploy'&&Math.abs(c.x)===4.2&&c.z<=0&&c.z>=-12.7&&Number.isInteger(c.z*10);
    buf[i++]=(c.side<<7)|(short?64:0)|(kind<<3)|(c.kind==='emote'?c.id:c.slot??0);
    if(c.kind!=='deploy')continue;
    buf[i++]=c.id;
    if(short)buf[i++]=(c.x<0?128:0)|(-c.z*10);
    else {
      const x=Math.round(c.x*10000),z=Math.round(c.z*10000);
      if(x/10000!==c.x||z/10000!==c.z)return plain();
      i=buf.writeIntLE(x,i,3);
      i=buf.writeIntLE(z,i,3);
    }
  }
  return deflateRawSync(buf.subarray(0,i));
}
export function decode(bytes){
  const raw=inflateRawSync(bytes,{maxOutputLength:262144}),line=raw.indexOf(10);
  if(line<0)return JSON.parse(raw);
  const {codec,...meta}=JSON.parse(raw.subarray(0,line));
  if(codec!==1)throw Error('unknown replay codec');
  const log=[];
  let tick=0;
  for(let i=line+1;i<raw.length;){
    tick+=raw.readUInt16LE(i);i+=2;
    const tag=raw.readUInt8(i++),kind=kinds[(tag>>3)&7];
    if(!kind)throw Error('invalid replay command');
    const c={tick,side:tag>>7,kind};
    if(kind==='emote')c.id=tag&7;
    if(kind==='deploy'){
      c.slot=tag&7;c.id=raw.readUInt8(i++);
      if(tag&64){
        const point=raw.readUInt8(i++);
        c.x=point&128?-4.2:4.2;c.z=-(point&127)/10;
      }else{
        c.x=raw.readIntLE(i,3)/10000;i+=3;
        c.z=raw.readIntLE(i,3)/10000;i+=3;
      }
    }
    log.push(c);
  }
  return {...meta,log};
}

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
      const bytes=encode(r);
      if(bytes.length>=16384)throw Error('replay limit');
      await request(id,bytes.toString('base64'));
      return bytes.length;
    },
    async load(id){
      const line=await request(id,null);
      return line==='-'?null:decode(Buffer.from(line,'base64'));
    }
  };
}
