import {DatabaseSync} from 'node:sqlite';
// Real SQLite, not a fake successful admission: SQL predicates run unchanged.
export function sqliteD1(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE rate_counter(k TEXT PRIMARY KEY,n INTEGER NOT NULL DEFAULT 0,last INTEGER NOT NULL DEFAULT 0,exp INTEGER NOT NULL) WITHOUT ROWID;
 CREATE TABLE blocklist(type TEXT,value TEXT,note TEXT DEFAULT '',created_at INTEGER DEFAULT 0,PRIMARY KEY(type,value));
 CREATE TABLE parse_log(id INTEGER PRIMARY KEY,ts INTEGER,site TEXT,url TEXT,ok INTEGER,status INTEGER,reason TEXT,ip TEXT,country TEXT,region TEXT,city TEXT,device_id TEXT,ua TEXT,fp TEXT);
 CREATE TABLE chat_sessions(id TEXT PRIMARY KEY,token_hash TEXT NOT NULL,site TEXT NOT NULL,page TEXT NOT NULL DEFAULT '',ip TEXT NOT NULL DEFAULT '',country TEXT NOT NULL DEFAULT '',region TEXT NOT NULL DEFAULT '',city TEXT NOT NULL DEFAULT '',device_id TEXT NOT NULL DEFAULT '',ua TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'open',unread_admin INTEGER NOT NULL DEFAULT 0,unread_user INTEGER NOT NULL DEFAULT 0,last_msg TEXT NOT NULL DEFAULT '',last_sender TEXT NOT NULL DEFAULT '',last_msg_at INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL) WITHOUT ROWID;
 CREATE TABLE chat_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,session_id TEXT NOT NULL,sender TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',att_key TEXT NOT NULL DEFAULT '',att_type TEXT NOT NULL DEFAULT '',att_name TEXT NOT NULL DEFAULT '',att_size INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
 CREATE TABLE chat_presence(k TEXT PRIMARY KEY,last_seen INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;`);
 return {db,prepare(sql){let args=[];const q={bind(...a){args=a;return q},async first(){const r=db.prepare(sql).get(...args);return r?{...r}:null},async all(){return {results:db.prepare(sql).all(...args)}},async run(){const r=db.prepare(sql).run(...args);return{success:true,meta:{changes:Number(r.changes)}}}};return q;}};
}
export function testRequest(r){if(r.headers.has('cf-connecting-ip'))return r;const h=new Headers(r.headers);h.set('cf-connecting-ip','203.0.113.11');return new Request(r,{headers:h});}
