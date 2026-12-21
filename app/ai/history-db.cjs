'use strict';
// Immutable events are interned once. A fork copies only ordered references, never tool output or images.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const fold = text => String(text || '').toLocaleLowerCase('tr-TR').replaceAll('ı','i');
const isUser = e => e.type === 'history-user';
function message(e) {
  if (isUser(e) || e.type === 'history-local') return String(e.data || '');
  const item = e.data?.params?.item;
  return item?.type === 'agentMessage' ? String(item.text || '') : null;
}
function metadata(r) {
  const { newThisRun, held, seenAt, ...meta } = r;
  return JSON.stringify(meta);
}
class HistoryDB {
  constructor(dir) {
    fs.mkdirSync(dir, {recursive:true});
    this.file = path.join(dir, 'charles-history.sqlite');
    this.withDb(db => {
      const v = db.prepare('PRAGMA user_version').get().user_version;
      if (v > 1) throw Error('Geçmiş, Charles’ın daha yeni bir sürümüne ait.');
      if (!v) db.exec(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, meta TEXT NOT NULL, n INTEGER NOT NULL, users INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, hash BLOB NOT NULL UNIQUE, body TEXT NOT NULL, search TEXT, model TEXT, stamp INTEGER);
        CREATE TABLE IF NOT EXISTS timeline (room TEXT REFERENCES rooms(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL, event INTEGER NOT NULL REFERENCES events(id), user_no INTEGER, PRIMARY KEY(room,seq)) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS by_text ON events(search) WHERE search IS NOT NULL;
        CREATE INDEX IF NOT EXISTS by_event ON timeline(event);
        CREATE UNIQUE INDEX IF NOT EXISTS by_user ON timeline(room,user_no) WHERE user_no IS NOT NULL;
        PRAGMA user_version=1;
        COMMIT;`);
    });
  }
  withDb(fn) {
    if (!this.db) {
      this.db = new DatabaseSync(this.file);
      this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA cache_size=-2048; PRAGMA synchronous=FULL');
    }
    try { return fn(this.db); }
    finally { if (!process.versions.electron) this.close(); }
  }
  close() {
    if (this.db) this.db.close();
    this.db = null;
  }
  load() {
    return this.withDb(db => {
      const state = db.prepare('SELECT body FROM state WHERE id=1').get();
      if (!state) return null; // uncommitted migration is retried from the original JSON
      const rooms = db.prepare('SELECT meta,n,users FROM rooms ORDER BY rowid').all()
        .map(({meta,n,users}) => ({...JSON.parse(meta), stored:{n,users,meta}}));
      return {...JSON.parse(state.body),rooms};
    });
  }
  save(sessions, compact, migrating = false) {
    const rooms = [...sessions.rooms.values()].filter(r => !r.temporary && (r._log.users || r._log.tail.some(isUser)));
    const ids = new Set(rooms.map(r => r.id));
    const state = JSON.stringify({active:ids.has(sessions.active) ? sessions.active : rooms[0]?.id ?? null,
      counter:sessions.counter, folders:sessions.folders, projects:sessions.projects, autoFolders:sessions.autoFolders});
    const changes = [];
    this.withDb(db => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const upsert = db.prepare(`INSERT INTO rooms VALUES(?,?,?,?) ON CONFLICT(id)
          DO UPDATE SET meta=excluded.meta,n=excluded.n,users=excluded.users`);
        const insert = db.prepare('INSERT OR IGNORE INTO events(hash,body,search,model,stamp) VALUES(?,?,?,?,?)');
        const link = db.prepare('INSERT INTO timeline SELECT ?,?,id,? FROM events WHERE hash=?');
        const fork = db.prepare('INSERT INTO timeline SELECT ?,seq,event,user_no FROM timeline WHERE room=? AND seq<?');
        for (const r of rooms) {
          const log = r._log, meta = metadata(r);
          if (!log.tail.length && meta === log.meta && !log.fork) continue;
          const events = compact(log.tail);
          let n = log.n, users = log.users;
          upsert.run(r.id,meta,n+events.length,users+events.filter(isUser).length);
          if (log.fork && fork.run(r.id,log.fork,n).changes !== n) throw Error('Eksik sohbet dalı.');
          for (const event of events) {
            const body = JSON.stringify(event);
            const hash = createHash('sha256').update(body).digest();
            const text = message(event);
            insert.run(hash,body,text === null ? null : fold(text),isUser(event) ? event.model || null : null,Number(event.at)||null);
            if (link.run(r.id,n++,isUser(event) ? users++ : null,hash).changes !== 1) throw Error('Sohbet kaydı eksik.');
          }
          if (migrating && (n !== log.tail.length || users !== log.tail.filter(isUser).length))
            throw Error('Sohbet aktarımı doğrulanamadı.');
          changes.push({log,n,users,meta});
        }
        let deleted = false;
        for (const {id} of db.prepare('SELECT id FROM rooms').all()) if (!ids.has(id)) {
          db.prepare('DELETE FROM rooms WHERE id=?').run(id);
          deleted = true;
        }
        if (deleted) db.exec('DELETE FROM events WHERE NOT EXISTS(SELECT 1 FROM timeline WHERE event=events.id)');
        db.prepare('INSERT INTO state VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE body<>excluded.body').run(state);
        if (migrating && (db.prepare('PRAGMA foreign_key_check').get() ||
            db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n !== rooms.length)) throw Error('Geçmiş doğrulanamadı.');
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    });
    for (const {log,n,users,meta} of changes) Object.assign(log,{n,users,meta,tail:[],fork:null});
  }
  read(r, textOnly = false) {
    const log = r._log;
    const rows = log.n ? this.withDb(db => db.prepare(`SELECT body FROM timeline t JOIN events e ON t.event=e.id
      WHERE room=? AND seq<? ${textOnly ? 'AND search IS NOT NULL' : ''} ORDER BY seq`).all(log.fork || r.id, log.n)) : [];
    return rows.map(row => JSON.parse(row.body)).concat(log.tail);
  }
  user(r,index) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= r._log.users) throw Error('Mesaj bulunamadı.');
    return this.withDb(db => {
      const row = db.prepare('SELECT seq,body FROM timeline JOIN events ON event=id WHERE room=? AND user_no=?').get(r._log.fork || r.id, index);
      if (!row) throw Error('Mesaj bulunamadı.');
      return {seq:row.seq,event:JSON.parse(row.body)};
    });
  }
  search(q) {
    return this.withDb(db => new Set(db.prepare(`SELECT DISTINCT room FROM events e INDEXED BY by_text CROSS JOIN timeline t
      ON t.event=e.id WHERE e.search IS NOT NULL AND instr(replace(e.search,'ı','i'),?)>0`) // rows of v1.1.6/7 still have ı
     .all(q).map(row => row.room)));
  }
  // The first answer in a page can belong to a turn spanning many older pages.
  // Read only indexed text events back to the start of that turn, never tool payloads.
  precedingNotes(r, before, turnId) {
    const { n, tail, fork } = r._log;
    const notes = [];
    const visit = event => {
      if (event.type === 'history-user') return !!event.steer;
      const item = event.data?.params?.item;
      if (item?.type !== 'agentMessage') return true;
      if (item.phase !== 'commentary' || !String(item.id).startsWith(turnId + '-')) return false;
      if (/-(?:agy|claude)-note-/.test(item.id)) notes.push(item.text);
      return true;
    };
    for (let i = before - n - 1; i >= 0; i--) if (!visit(tail[i])) return notes.reverse();
    if (n) this.withDb(db => {
      const rows = db.prepare(`SELECT body FROM timeline t JOIN events e ON t.event=e.id
        WHERE room=? AND seq<? AND e.search IS NOT NULL ORDER BY seq DESC`);
      for (const row of rows.iterate(fork || r.id, Math.min(n, before))) {
        if (!visit(JSON.parse(row.body))) break;
      }
    });
    return notes.reverse();
  }
  page(r, before) {
    const {n,users,tail,fork} = r._log;
    const end = before ?? n+tail.length;
    if (!Number.isSafeInteger(end) || end<0 || end>n+tail.length) throw Error('Geçersiz sayfa.');
    const events = [];
    let bytes = 0, count = 0, cursor = end;
    const add = (event,length) => {
      if (events.length && bytes+length > 512*1024) return false;
      bytes += length;
      events.push(event);
      cursor--;
      if (isUser(event)) count++;
      return events.length < 100 && count < 20;
    };
    let more = true;
    while (cursor>n && more) {
      const event = tail[cursor-n-1];
      more = add(event,Buffer.byteLength(JSON.stringify(event)));
    }
    const room = fork || r.id;
    let ordinal = 0, model = null, at = 0;
    if (n) this.withDb(db => {
      if (more && cursor) {
        const rows = db.prepare(`SELECT body FROM timeline t JOIN events e ON e.id=t.event
          WHERE room=? AND seq<? ORDER BY seq DESC LIMIT 100`);
        for (const row of rows.iterate(room,cursor)) if (!add(JSON.parse(row.body),Buffer.byteLength(row.body))) break;
      }
      if (cursor) {
        const prev = db.prepare(`SELECT user_no,model,stamp FROM timeline JOIN events ON event=id
          WHERE room=? AND seq<? AND user_no IS NOT NULL ORDER BY seq DESC LIMIT 1`).get(room,Math.min(cursor,n));
        ordinal = prev ? prev.user_no+1 : 0;
        model = prev?.model;
        at = prev?.stamp;
      }
    });
    if (cursor>n) {
      ordinal = users;
      for (let i=0;i<cursor-n;i++) if (isUser(tail[i])) {
        ordinal++;
        model = tail[i].model || model;
        at = tail[i].at || at;
      }
    }
    return {events:events.reverse(),before:cursor,ordinal,model,at};
  }
}
module.exports = {HistoryDB, message, fold};
