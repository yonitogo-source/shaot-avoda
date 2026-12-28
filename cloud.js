/* סנכרון המכשירים של המנהל דרך Google Drive. לגוגל עולים רק קבצים מוצפנים, וההרשאה היא רק לקבצים שהאפליקציה יצרה. */
'use strict';
const G_CLIENT = '784825811611-91bdfis58v90fse18q9gaisar7pu61ad.apps.googleusercontent.com';   // מזהה ציבורי, לא סוד
const G_SCOPE = 'https://www.googleapis.com/auth/drive.file', G_API = 'https://www.googleapis.com/drive/v3/files', G_UP = 'https://www.googleapis.com/upload/drive/v3/files';
const G = { tok: null, exp: 0, busy: null, st: '', msg: '' };
let gGo = u => { location.href = u; };
const gErr = (c, m) => Object.assign(new Error(m), { code: c }), gReady = () => !!G.tok && Date.now() < G.exp - 6e4;
try { [G.tok, G.exp] = JSON.parse(sessionStorage.getItem('shaot:t') || '[null,0]'); } catch { /* מתחברים מחדש */ }
const gRedirect = () => new URL('./', location.href.split(/[?#]/)[0]).href;
async function gLogin(act, quiet) {
  if (navigator.onLine === false) throw gErr('net', 'אין אינטרנט כרגע'); const n = uid(), g = await kvGet('g'); if (K) await kvPut('tmpk', { K, at: Date.now() });
  localStorage.setItem('shaot:g', JSON.stringify({ n, act, at: Date.now() }));
  gGo('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: G_CLIENT, redirect_uri: gRedirect(), response_type: 'token', scope: G_SCOPE, state: 'shaot-' + n, ...(quiet ? { prompt: 'none' } : g?.mail ? {} : { prompt: 'select_account' }), ...(g?.mail ? { login_hint: g.mail } : {}) }));
}
function gReply() {
  const q = new URLSearchParams(location.hash.slice(1)), s = q.get('state') || ''; if (!s.startsWith('shaot-')) return null; let p = null; try { p = JSON.parse(localStorage.getItem('shaot:g') || 'null'); } catch { /* נדחה למטה */ } localStorage.removeItem('shaot:g'); history.replaceState(null, '', location.pathname);
  if (!p || s !== 'shaot-' + p.n || Date.now() - p.at > 9e5) return { act: '', error: 'ההתחברות לגוגל לא הושלמה. נסו שוב.' }; const e = q.get('error');
  if (e) return { act: p.act, quiet: /interaction|login|consent|selection/.test(e), error: e === 'access_denied' ? 'ההתחברות לגוגל בוטלה. שום דבר לא השתנה.' : 'צריך להתחבר שוב לגוגל.' };
  if (!(q.get('scope') || '').split(' ').includes(G_SCOPE)) return { act: p.act, error: 'לא סומנה ההרשאה לשמור קבצים. נסו שוב וסמנו אותה.' };
  G.tok = q.get('access_token'); G.exp = Date.now() + (+q.get('expires_in') || 3600) * 1000; try { sessionStorage.setItem('shaot:t', JSON.stringify([G.tok, G.exp])); } catch { /* נשאר בזיכרון */ } return { act: p.act };
}
async function gx(url, o = {}, raw) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 9e4); let r; try { r = await fetch(url, { ...o, signal: c.signal, headers: { Authorization: 'Bearer ' + G.tok, ...(o.headers || {}) } }); } catch { throw gErr('net', 'אין תשובה מגוגל. בדקו את הקליטה.'); } finally { clearTimeout(t); }
  if (r.status === 401) { G.tok = null; sessionStorage.removeItem('shaot:t'); throw gErr('auth', 'צריך להתחבר שוב לגוגל'); } if (!r.ok) throw gErr('http', r.status === 403 ? 'גוגל לא אישר גישה, או שהאחסון מלא' : `גוגל החזיר שגיאה (${r.status})`); return raw ? r.text() : r.json();
}
async function gList(t) { let out = [], pg = ''; do { const j = await gx(G_API + '?' + new URLSearchParams({ q: `appProperties has { key='shaot' and value='${t}' } and trashed=false`, fields: 'nextPageToken,files(id,modifiedTime,appProperties)', orderBy: 'createdTime', pageSize: '200', ...(pg ? { pageToken: pg } : {}) })); out = out.concat(j.files || []); pg = j.nextPageToken || ''; } while (pg); return out; }
const gText = id => gx(`${G_API}/${encodeURIComponent(id)}?alt=media`, {}, true), gTrash = id => gx(`${G_API}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
async function gFolder() { const L = await gList('folder'); if (L[0]) return L[0].id; return (await gx(G_API + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'שעות עבודה (מוצפן)', mimeType: 'application/vnd.google-apps.folder', appProperties: { shaot: 'folder' } }) })).id; }
/* כותבים, קוראים בחזרה ומשווים. רק אז נחשב שמור */
async function gWrite(id, name, props, text) { const bd = 'sh' + uid(), meta = id ? {} : { name, mimeType: 'application/json', parents: [await gFolder()], appProperties: props }, body = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${text}\r\n--${bd}--`, r = await gx(`${G_UP}${id ? '/' + encodeURIComponent(id) : ''}?uploadType=multipart&fields=id,modifiedTime`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body }); if (await gText(r.id) !== text) throw gErr('verify', 'הקובץ בגוגל לא זהה למה שנשלח. נסו שוב.'); return r; }
/* ---------- המפתח של המנהל */
const kidOf = async raw => (await digest(raw)).slice(0, 12), packV = v => JSON.stringify({ k: 'shaot-vault', id: v.id, at: v.at || 0, it: v.it, s: b64(v.salt), iv: b64(v.iv), ct: b64(v.ct) }), openV = t => { const j = JSON.parse(t); if (j.k !== 'shaot-vault' || !j.id || !(j.it >= 1e5 && j.it <= 5e6)) throw gErr('format', 'קובץ ההצפנה בגוגל פגום. לא שיניתי דבר.'); return { id: j.id, at: j.at, it: j.it, salt: unb(j.s), iv: unb(j.iv), ct: unb(j.ct) }; };
async function unwrapV(v, pw) { try { return unb(await dec(await pbk(pw, v.salt, v.it), v)); } catch { throw new Error('הסיסמה לא נכונה'); } }
async function wrapV(raw, pw) { const salt = crypto.getRandomValues(new Uint8Array(16)); return { salt, it: 600000, id: await kidOf(raw), at: Date.now(), ...await enc(await pbk(pw, salt), b64(raw)) }; }
const askOld = async v => { const p = inp('', { type: 'password', id: 'gpw', autocomplete: 'current-password' }); let raw = null; await modal('הסיסמה של המנהל', ['כבר יש ניהול שמור בחשבון הזה. הקלידו את הסיסמה שבחרתם במכשיר הראשון.', F('סיסמה', p)], [['המשך', async () => { raw = await unwrapV(v, p.value); return true; }, ''], ['ביטול', null]]); if (!raw) throw gErr('cancel', 'הסנכרון בוטל. שום דבר לא השתנה.'); return raw; };
/* מעבר למפתח של המכשיר הראשון: הכול מוצפן מחדש, ורק אז המפתח מתחלף */
async function adopt(raw, v) { const K2 = await aes(raw), W = {}; for (const d of S.docs) { const x = await kvGet('doc:' + d.id); if (x) W['doc:' + d.id] = await encB(K2, await SC.decrypt({ name: 'AES-GCM', iv: x.iv }, K, x.ct)); } W.st = await enc(K2, S); W.vault = v; await tx('readwrite', s => { for (const k in W) s.put(W[k], k); }); K = K2; chan?.postMessage('key'); }
async function gVault() { const L = await gList('vault'), mine = await kvGet('vault'); if (!L.length) { await gWrite(null, 'הצפנה - לא למחוק.json', { shaot: 'vault' }, packV(mine)); return; } const v = openV(await gText(L[0].id)); if (v.id !== mine.id) await adopt(await askOld(v), v); else if ((mine.at || 0) > (v.at || 0)) await gWrite(L[0].id, '', null, packV(mine)); else if ((v.at || 0) > (mine.at || 0)) await kvPut('vault', v); }
/* ---------- איחוד: שום רישום, אישור או מסמך לא נדרס בגרסה ישנה */
const stable = x => Array.isArray(x) ? '[' + x.map(stable).join() + ']' : x && typeof x === 'object' ? '{' + Object.keys(x).sort().filter(k => x[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(x[k])).join() + '}' : JSON.stringify(x);
const by = k => (a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0), shareS = s => ({ jwk: s.jwk, pub: s.pub, old: (s.old || []).slice().sort(by('pub')), ww: s.ww, who: s.who, cfg: s.cfg || 0, E: s.E.map(e => ({ ...e, was: (e.was || []).slice().sort(), sat: e.sat || 0, rec: e.rec.slice().sort(by('id')), abs: e.abs.slice().sort(by('id')) })).sort(by('id')), docs: s.docs.slice().sort(by('id')) });
function mergeS(s, x) {
  if (x.pub !== s.pub) { if (!s.fresh) s.old = [...(s.old || []), { pub: s.pub, jwk: s.jwk }]; s.jwk = x.jwk; s.pub = x.pub; } delete s.fresh; s.old = [...new Map([...(s.old || []), ...(x.old || [])].filter(o => o.pub !== s.pub).map(o => [o.pub, o])).values()];
  if ((x.cfg || 0) > (s.cfg || 0) || (!s.cfg && !x.cfg && !s.E.length)) { s.ww = x.ww; s.who = x.who; s.cfg = x.cfg || 0; }
  for (const e of x.E) { const o = s.E.find(q => q.id === e.id || q.was?.includes(e.id) || e.was?.includes(q.id)); if (!o) { s.E.push(e); continue; } if (e.was?.includes(o.id)) { o.id = e.id; } o.was = [...new Set([...(o.was || []), ...(e.was || [])])].filter(i => i !== o.id); o.rec = mergeRecs(o.rec, e.rec); o.abs = mergeRecs(o.abs, e.abs); if (e.at > o.at) o.name = e.name; o.at = Math.max(o.at, e.at); if ((e.sat || 0) > (o.sat || 0) || (!o.sat && !o.start)) { o.start = e.start || ''; o.sat = e.sat || 0; } for (const k in e.dec) if (!o.dec[k] || e.dec[k].at > o.dec[k].at) o.dec[k] = e.dec[k]; }
  for (const d of x.docs) { const o = s.docs.find(q => q.id === d.id); if (!o) s.docs.push(d); else if (d.del) o.del = true; }
}
async function encB(key, buf) { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, ct: new Uint8Array(await SC.encrypt({ name: 'AES-GCM', iv }, key, buf)) }; }
const gSync = () => G.busy ||= doSync().finally(() => { G.busy = null; });
async function doSync() {
  const paint = (s, m = '') => { G.st = s; G.msg = m; const b = $('#sy'); if (b) b.replaceChildren(syncT()); }; paint('run');
  try {
    if (!gReady()) throw gErr('auth', 'צריך להתחבר לגוגל'); await gVault(); const g = await kvGet('g') || {}; if (!g.mail) try { g.mail = (await gx('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).user?.emailAddress || ''; } catch { g.mail = ''; }
    const kid = (await kvGet('vault')).id, before = stable(shareS(S)); let L, again = 0;
    do {
      L = await gList('state'); let rem = ''; for (const f of L) { const j = JSON.parse(await gText(f.id)); if (j.k !== 'shaot-cloud' || j.kid !== kid) throw gErr('format', 'נמצא בגוגל קובץ שמוצפן במפתח אחר. לא נגעתי בו.'); const x = await dec(K, { iv: unb(j.iv), ct: unb(j.ct) }); rem = L.length === 1 ? stable(shareS(x)) : ''; await upd(s => mergeS(s, x), true); }
      const now = stable(shareS(S)); if (rem === now) break;
      if (L[0]) { const c = await gx(`${G_API}/${encodeURIComponent(L[0].id)}?fields=modifiedTime`); if (c.modifiedTime !== L[0].modifiedTime) continue; }   // מכשיר אחר שמר ברגע זה: קוראים שוב
      const e = await enc(K, shareS(S)); await gWrite(L[0]?.id, 'שעות מוצפנות - לא למחוק.json', { shaot: 'state' }, JSON.stringify({ k: 'shaot-cloud', v: 1, kid, iv: b64(e.iv), ct: b64(e.ct) })); for (const f of L.slice(1)) await gTrash(f.id); break;
    } while (++again < 4);
    const D = new Map((await gList('doc')).map(f => [f.appProperties?.did, f])); for (const d of S.docs) { const f = D.get(d.id); if (d.del) { if (f) await gTrash(f.id); await kvDel('doc:' + d.id); continue; } const x = f ? null : await kvGet('doc:' + d.id); if (x) await gWrite(null, 'מסמך מוצפן.json', { shaot: 'doc', did: d.id }, JSON.stringify({ k: 'shaot-docf', kid, iv: b64(x.iv), ct: b64(x.ct) })); }
    await kvPut('g', { ...g, on: true, at: Date.now() }); paint('ok'); if (stable(shareS(S)) !== before) draw(); return true;
  } catch (e) { paint(e.code === 'auth' ? 'auth' : 'err', e.message); throw e; }
}
async function docGet(d) { let x = await kvGet('doc:' + d.id); if (x) return x; if (!gReady()) throw new Error('המסמך נשמר ממכשיר אחר. התחברו לגוגל כדי להוריד אותו.'); const f = (await gList('doc')).find(q => q.appProperties?.did === d.id); if (!f) throw new Error('המסמך עוד לא הועלה מהמכשיר השני'); const j = JSON.parse(await gText(f.id)); x = { iv: unb(j.iv), ct: unb(j.ct) }; await kvPut('doc:' + d.id, x); return x; }
async function gAuto() { if (role !== 'mgr' || !K || !S || !gReady() || navigator.onLine === false || !(await kvGet('g'))?.on) return; try { await gSync(); } catch (e) { console.warn(e.message); } }
const gSoon = () => { clearTimeout(G.t); G.t = setTimeout(gAuto, 2500); };
const syncT = () => ({ run: 'מסנכרן…', ok: '☁ מסונכרן', auth: '☁ חיבור מחדש', err: '⚠ לא סונכרן' }[G.st] || '☁ סנכרון');
async function syncTap() { if (!gReady()) return gLogin('sync'); try { await gSync(); toast('✓ מסונכרן'); } catch (e) { if (e.code === 'auth') return gLogin('sync'); throw e; } }
/* ---------- שחזור סיסמה דרך החשבון של המנהל, רק אם בחר בכך */
async function recSave() { const p = inp('', { type: 'password' }); if (!await modal('שחזור סיסמה דרך גוגל', ['אם תשכח את הסיסמה, תוכל לבחור חדשה דרך חשבון הגוגל שלך.', 'המשמעות: מי שנכנס לחשבון הגוגל שלך יוכל לפתוח גם את השעות והמסמכים. מומלץ רק עם אימות דו-שלבי.', F('הסיסמה הנוכחית', p)], [['שמירת מפתח שחזור', async () => { const raw = await unlock(p.value), L = await gList('rec'); await gWrite(L[0]?.id, 'מפתח שחזור לשעות - לא למחוק ולא לשתף.json', { shaot: 'rec' }, JSON.stringify({ k: 'shaot-rec', id: await kidOf(raw), r: b64(raw) })); await kvPut('g', { ...(await kvGet('g')), rec: Date.now() }); return true; }, ''], ['ביטול', null]])) return; draw(); toast('✓ נשמר'); }
async function recUse() { const L = await gList('rec'); if (!L[0]) throw new Error('לא נשמר מפתח שחזור בחשבון הזה.'); const j = JSON.parse(await gText(L[0].id)), raw = unb(j.r), mine = await kvGet('vault'); if (mine && mine.id && mine.id !== j.id) throw new Error('מפתח השחזור לא מתאים לנתונים שבמכשיר הזה.'); const v = await newPw(raw, 'סיסמה חדשה'); if (!v) return; if (await kvGet('st')) { try { await dec(await aes(raw), await kvGet('st')); } catch { throw new Error('מפתח השחזור לא מתאים לנתונים שבמכשיר הזה.'); } } await kvPut('vault', v); await openWith(raw); toast('✓ הסיסמה הוחלפה'); }
async function newPw(raw, title) { const a = inp('', { type: 'password', id: 'p1', autocomplete: 'new-password' }), b = inp('', { type: 'password', id: 'p2', autocomplete: 'new-password' }); let v = null; await modal(title, ['לפחות 10 תווים. שמרו אותה במקום בטוח.', F('סיסמה', a), F('שוב', b)], [['המשך', async () => { if (a.value.length < 10) return 'צריך לפחות 10 תווים'; if (a.value !== b.value) return 'הסיסמאות לא זהות'; v = await wrapV(raw, a.value); return true; }, ''], ['ביטול', null]]); return v; }
/* נכנסים עם מפתח פתוח. במכשיר חדש מתחילים ריק, והסנכרון ממלא */
async function openWith(raw) { const k = await aes(raw); if (role !== 'mgr') setRole('mgr'); K = k; if (await kvGet('st')) await load(); else { const kp = await SC.generateKey(EC, true, ['deriveBits']); S = { jwk: await SC.exportKey('jwk', kp.privateKey), pub: b64(await SC.exportKey('raw', kp.publicKey)), E: [], ww: WW5, docs: [], who: '', bk: 0, fresh: true }; await kvPut('st', await enc(K, S)); } tab = 'hours'; draw(); }
async function joinMgr() { const L = await gList('vault'); if (!L.length) throw new Error('לא נמצא ניהול שמור בחשבון הזה. במכשיר הראשון: "חיבור וגיבוי", ואז "חיבור לגוגל".'); const v = openV(await gText(L[0].id)), raw = await askOld(v); useDb('mgr'); await kvPut('vault', v); await openWith(raw); await kvPut('g', { on: true }); await gSync(); toast('✓ המכשיר מחובר ומסונכרן'); }
