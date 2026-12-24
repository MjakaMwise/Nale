// Nale V3

// Firebase Cred
const firebaseConfig = {
  apiKey: "AIzaSyD4lx6Je-fD-DdBYCm8NqNoo_ShE5qZdTs",
  authDomain: "nale-bc514.firebaseapp.com",
  databaseURL: "https://nale-bc514-default-rtdb.firebaseio.com",
  projectId: "nale-bc514",
  storageBucket: "nale-bc514.appspot.com",
  messagingSenderId: "577549937802",
  appId: "1:577549937802:web:5008463f47f321fb139173",
  measurementId: "G-9BQ5L3ZC16"
};

// Without the Firebase files (no internet) the chat cannot start: say so
if(!window.firebase){
  document.querySelector('.boot-text').textContent = 'The chat could not be loaded. Check your internet connection and reload the page.';
  throw new Error('Firebase could not be loaded');
}
firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const NOW = firebase.database.ServerValue.TIMESTAMP;

// DOM
const body = document.body;
const shell = document.querySelector('.shell');
const splash = document.getElementById('splash');
const join = document.getElementById('join');
const joinForm = document.getElementById('joinForm');
const joinError = document.getElementById('joinError');
const nameInput = document.getElementById('nameInput');
const joinBtn = document.getElementById('joinBtn');
const logoutBtn = document.getElementById('logoutBtn');
const themeBtn = document.getElementById('themeBtn');
const chatBtn = document.getElementById('chatBtn');
const peopleBtn = document.getElementById('peopleBtn');

const userList = document.getElementById('userList');
const searchUsers = document.getElementById('searchUsers');
const messagesEl = document.getElementById('messages');
const inlineLoader = document.getElementById('inlineLoader');

const composer = document.getElementById('composer');
const msgInput = document.getElementById('msgInput');
const sendBtn = document.getElementById('sendBtn');
const noticeEl = document.getElementById('notice');

const meAvatar = document.getElementById('meAvatar');
const meName = document.getElementById('meName');
const meTime = document.getElementById('meTime');

const peerAvatar = document.getElementById('peerAvatar');
const peerName = document.getElementById('peerName');
const peerStatus = document.getElementById('peerStatus');
const allBtn = document.getElementById('allBtn');
const liveChip = document.getElementById('liveChip');

// Limits. The first three are also in database.rules.json: change them in both places
const MAX_NAME = 15;
const MAX_MESSAGES = 300;            // the newest messages, more are not shown
const NAME_FREE_AFTER = 3 * 60_000;  // a name is free again after this time without a sign of life
const SIGN_OF_LIFE = NAME_FREE_AFTER / 4;

// State
let currentName = '';                // the name this browser holds, '' while not joined
let selectedFilter = null;           // selected username from left; null => all
let online = false;
let everOnline = false;
let loading = true;                  // until the first messages are here
let followEnd = true;                // scroll along with new messages?
const MESSAGES = new Map();          // id -> {name, message, timestamp}
const PENDING = new Set();           // ids of own messages the server has not confirmed yet
const MINE = new Set(readList('myMessages')); // ids of messages sent from this browser

// Helpers
function readList(key){
  try{ const list = JSON.parse(localStorage.getItem(key)); return Array.isArray(list) ? list : []; }
  catch{ return []; }
}
function wait(ms){ return new Promise(done => setTimeout(done, ms)); }
function el(tag, className, text){
  const node = document.createElement(tag);
  if(className) node.className = className;
  if(text) node.textContent = text;
  return node;
}
// Puts nodes into parent in this order and does not touch those that are already in place
function arrange(parent, nodes){
  let next = parent.firstChild;
  for(const node of nodes){
    if(node === next) next = next.nextSibling;
    else parent.insertBefore(node, next);
  }
  while(next){ const old = next; next = next.nextSibling; old.remove(); }
}
function avatarFor(name){
  const hues = [270, 200, 150, 120, 20, 330, 10, 60, 190];
  let h=0; for(let i=0;i<name.length;i++){ h=(h+name.charCodeAt(i))%hues.length; }
  return `linear-gradient(135deg, hsl(${hues[h]} 70% 55%), hsl(${(hues[h]+30)%360} 70% 40%))`;
}
function timeNow(){ return formatTime(Date.now()); }
function formatTime(ts){ return new Date(ts).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}); }
function formatDay(ts){
  const day = new Date(ts).toDateString();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
  if(day === new Date().toDateString()) return 'Today';
  if(day === yesterday.toDateString()) return 'Yesterday';
  return new Date(ts).toLocaleDateString([], {weekday:'short', day:'numeric', month:'short', year:'numeric'});
}
// One line above the message box, for things that went wrong
function say(problem = ''){
  noticeEl.textContent = problem || (everOnline && !online ? 'You are offline. The chat goes on when the internet is back.' : '');
  noticeEl.hidden = !noticeEl.textContent;
}

// Names
// Characters nobody can see would make two names look the same: they are taken out of a
// name before joining, and shown as a box in names that came into the database another way.
const INVISIBLE = /(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const EMOJI_OR_INVISIBLE = /([\p{Extended_Pictographic}\p{Emoji_Modifier}][\u200D\uFE0F]+)|(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;
function cleanName(typed){
  return typed.normalize('NFC').replace(/\s+/g, ' ').replace(INVISIBLE, '').replace(/ +/g, ' ').trim();
}
function shownName(name){
  return name.replace(EMOJI_OR_INVISIBLE, (found, emoji) => emoji || '\u25A1');
}
function problemWith(name){
  if(!name) return 'Please type a name.';
  if(name.length > MAX_NAME) return `Please use at most ${MAX_NAME} characters.`;
  if(/[<>#$/[\]]/.test(name)) return 'A name cannot have these signs: < > / # $ [ ]';
  return '';
}

// Nobody can take a name that is in use. The first browser that asks for a free name holds it
// and shows with a secret token that it is still the same browser. The rules let nobody read
// the token, and accept a message under a name that is in use only together with it.
function holdName(name, seen = NOW){
  let token = localStorage.getItem('nameToken');
  if(!token){
    token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('nameToken', token);
  }
  const key = name.toLowerCase().replace(/\./g, ',');
  return { [`chatNames/${key}`]: { token, seen, proof: { [token]: NOW } } };
}
// Every write is also a sign of life, and the rules refuse two of them in the same millisecond.
// So one write waits for the other, and a refused one gets a second try (another tab may write too).
let lastWrite = Promise.resolve();
function write(changes){
  const send = () => db.ref().update(changes);
  const written = lastWrite.then(send).catch(() => wait(150).then(send));
  lastWrite = written.catch(() => {});
  return written;
}
function chatIsOpen(){
  return db.ref('chats').orderByChild('timestamp').limitToLast(1).once('value').then(() => true, () => false);
}
const CLOSED = 'The chat is closed at the moment. Please try again later.';

// Join and leave
function showShell(){ shell.classList.add('ready'); splash.style.display='none'; }
function showJoin(problem = '', name = ''){
  join.hidden = false; shell.inert = true;
  joinError.textContent = problem; joinError.hidden = !problem;
  if(name) nameInput.value = name;
  setJoining(false);
  nameInput.focus();
}
function hideJoin(){ join.hidden = true; shell.inert = false; }
function setJoining(busy){
  nameInput.disabled = busy;
  joinBtn.disabled = busy || nameInput.value.trim().length===0;
  joinBtn.textContent = busy ? 'Joining…' : 'Join';
}

async function joinAs(typed){
  const name = cleanName(typed);
  const problem = problemWith(name);
  if(problem) return showJoin(problem, typed);
  setJoining(true);
  const slow = setTimeout(() => {
    if(!join.hidden){ joinError.textContent = 'Still connecting. Check your internet connection.'; joinError.hidden = false; }
    else document.querySelector('.boot-text').textContent = 'Still connecting. Check your internet connection.';
  }, 6000);
  try{ await write(holdName(name)); }
  catch{
    return showJoin(await chatIsOpen()
      ? `The name “${shownName(name)}” is in use right now. Please take another one, or try again in a few minutes.`
      : CLOSED, name);
  }finally{ clearTimeout(slow); }

  currentName = name;
  localStorage.setItem('name', name);
  meName.textContent = shownName(name);
  meAvatar.style.background = avatarFor(name);
  msgInput.placeholder = `Message as ${shownName(name)}…`;
  tick();
  hideJoin();
  if(matchMedia('(pointer: fine)').matches) msgInput.focus(); // on a phone this would open the keyboard
  watchChat();
  render();
}

// A sign of life for the name, now and then and whenever the page or the connection comes back
async function keepName(){
  const name = currentName;
  if(!name || !online) return;
  try{ await write(holdName(name)); }
  catch{
    if(name !== currentName) return;
    currentName = '';
    showJoin(await chatIsOpen()
      ? `Somebody else started to use the name “${shownName(name)}” while you were away. Please take another one.`
      : CLOSED);
  }
}

async function logout(){
  const name = currentName;
  currentName = '';
  localStorage.removeItem('name');
  // Give the name free for others, but do not wait long when the internet is slow
  if(name && online) await Promise.race([write(holdName(name, 0)).catch(() => {}), wait(1500)]);
  location.reload();
}

// When the connection breaks before the answer of the server is here, Firebase sends the
// message again, and the rules refuse the second one. Then the first one has arrived.
function hasArrived(id){
  return newest().once('value').then(feed => feed.hasChild(id), () => false);
}

// Messages: one listener for the whole feed, everything on the page is drawn from MESSAGES
let watching = false;
function newest(){ return db.ref('chats').orderByChild('timestamp').limitToLast(MAX_MESSAGES); }
function watchChat(){
  if(watching) return;
  watching = true;
  const feed = newest();
  const keep = snap => {
    const {name, message, timestamp} = snap.val() || {};
    if(!name || typeof name !== 'string' || typeof message !== 'string' || typeof timestamp !== 'number') return;
    MESSAGES.set(snap.key, {name, message, timestamp});
    renderSoon();
  };
  feed.on('child_added', keep, () => { loading = false; watching = false; say(CLOSED); renderSoon(); });
  feed.on('child_changed', keep, () => {});
  feed.on('child_removed', snap => {
    if(PENDING.has(snap.key)) return;
    MESSAGES.delete(snap.key); messageNodes.delete(snap.key); renderSoon();
  }, () => {});
  feed.once('value').then(() => { loading = false; renderSoon(); }, () => {});
}

async function sendMessage(){
  const text = msgInput.value.trim();
  if(!text || !currentName) return;
  msgInput.value=''; sendBtn.disabled = true;
  say();
  selectedFilter = null;             // back to all messages, so that you see what you just wrote
  followEnd = true;

  const id = db.ref('chats').push().key;
  PENDING.add(id);
  MINE.add(id);
  MESSAGES.set(id, {name: currentName, message: text, timestamp: Date.now()});
  localStorage.setItem('myMessages', JSON.stringify([...MINE].slice(-MAX_MESSAGES)));
  render();
  try{
    await write({ ...holdName(currentName), [`chats/${id}`]: { name: currentName, message: text, timestamp: NOW } });
  }catch{
    if(await hasArrived(id)) return;
    MESSAGES.delete(id);
    if(!msgInput.value){ msgInput.value = text; sendBtn.disabled = false; }
    say('Your message was not sent. Please try again.');
    await keepName();                // says so if somebody else has the name now
  }finally{
    PENDING.delete(id);
    renderSoon();
  }
}

// Drawing
let renderPlanned = false;
function renderSoon(){
  if(renderPlanned) return;
  renderPlanned = true;
  setTimeout(() => { renderPlanned = false; render(); }, 30);
}
function render(){
  const rows = Array.from(MESSAGES, ([id, row]) => ({id, ...row}))
    .sort((a,b)=> PENDING.has(a.id)-PENDING.has(b.id) || a.timestamp-b.timestamp || (a.id<b.id ? -1 : 1));
  renderUsers(rows);
  renderHead();
  renderMessages(selectedFilter===null ? rows : rows.filter(row => row.name===selectedFilter));
}

const userNodes = new Map();         // name -> node
function userNode(name){
  if(!userNodes.has(name)){
    const li = el('li');
    const button = el('button', 'user');
    const avatar = el('div', 'avatar');
    avatar.style.background = avatarFor(name);
    const meta = el('div', 'meta');
    meta.append(el('div', 'title', shownName(name)), el('div', 'sub'));
    button.append(avatar, meta);
    button.addEventListener('click', () => {
      showOnly(selectedFilter===name ? null : name);
    });
    li.append(button);
    userNodes.set(name, li);
  }
  return userNodes.get(name);
}
function renderUsers(rows){
  const lastSeen = new Map(rows.map(row => [row.name, row.timestamp])); // name -> time of the last message
  const wanted = searchUsers.value.trim().toLowerCase();
  const names = Array.from(lastSeen.keys()).filter(name => name.toLowerCase().includes(wanted))
    .sort((a,b)=> lastSeen.get(b)-lastSeen.get(a));
  arrange(userList, names.length || !wanted ? names.map(name => {
    const node = userNode(name);
    const day = formatDay(lastSeen.get(name));
    node.querySelector('.sub').textContent = day==='Today' ? formatTime(lastSeen.get(name)) : day;
    node.firstChild.classList.toggle('active', selectedFilter===name);
    node.firstChild.setAttribute('aria-pressed', selectedFilter===name);
    return node;
  }) : [el('li', 'empty', 'Nobody with that name wrote here lately.')]);
  peopleBtn.textContent = lastSeen.size ? `People (${lastSeen.size})` : 'People';
}

function renderHead(){
  const all = selectedFilter===null;
  peerName.textContent = all ? 'Global Feed' : shownName(selectedFilter);
  peerStatus.textContent = all ? 'All messages' : 'Only this name';
  peerAvatar.style.background = all ? 'linear-gradient(135deg,#333,#111)' : avatarFor(selectedFilter);
  allBtn.hidden = all;
  peopleBtn.hidden = !all;           // a phone has no room for both
}

const messageNodes = new Map();      // message id -> node
function messageNode(row){
  if(!messageNodes.has(row.id)){
    const mine = MINE.has(row.id);   // own messages on the right, those of others on the left
    const node = el('div', 'msg ' + (mine ? 'right' : 'left'));
    const meta = el('div', 'meta');
    const who = el('bdi', 'who', shownName(row.name));
    meta.append(who, mine ? ' (you) • ' : ' • ', el('time'));
    node.append(meta, el('div', 'bubble', row.message));
    messageNodes.set(row.id, node);
  }
  const node = messageNodes.get(row.id);
  const time = node.querySelector('time');
  time.textContent = PENDING.has(row.id) ? 'Sending…' : formatTime(row.timestamp);
  time.title = new Date(row.timestamp).toLocaleString();
  return node;
}
const dayNodes = new Map();          // date -> node
function dayNode(ts){
  const date = new Date(ts).toDateString();
  if(!dayNodes.has(date)) dayNodes.set(date, el('div', 'day'));
  dayNodes.get(date).textContent = formatDay(ts);
  return dayNodes.get(date);
}
const nothingYet = el('div', 'empty', 'No messages here yet.');
function renderMessages(rows){
  const nodes = [];
  let lastDay = '';
  for(const row of rows){
    const day = new Date(row.timestamp).toDateString();
    if(day !== lastDay) nodes.push(dayNode(row.timestamp));
    lastDay = day;
    nodes.push(messageNode(row));
  }
  if(loading) nodes.push(inlineLoader);
  else if(!rows.length) nodes.push(nothingYet);
  arrange(messagesEl, nodes);
  if(followEnd) messagesEl.scrollTop = messagesEl.scrollHeight;
}

function showOnly(name){
  selectedFilter = name;
  followEnd = true;
  shell.classList.remove('people');
  render();
}
function tick(){ meTime.textContent = `Local time • ${timeNow()}`; }
function setTheme(theme){
  body.classList.toggle('theme-light', theme==='light');
  body.classList.toggle('theme-dark', theme!=='light');
}

// Events
nameInput.addEventListener('input', ()=> setJoining(false));
joinForm.addEventListener('submit', (e)=>{
  e.preventDefault();
  if(!joinBtn.disabled) joinAs(nameInput.value);
});
logoutBtn.addEventListener('click', logout);
themeBtn.addEventListener('click', ()=>{
  const theme = body.classList.contains('theme-light') ? 'dark' : 'light';
  localStorage.setItem('theme', theme);
  setTheme(theme);
});
searchUsers.addEventListener('input', render);
allBtn.addEventListener('click', ()=> showOnly(null));
// On a phone the participants and the chat are two screens
peopleBtn.addEventListener('click', ()=> shell.classList.add('people'));
chatBtn.addEventListener('click', ()=> shell.classList.remove('people'));

msgInput.addEventListener('input', ()=>{
  sendBtn.disabled = msgInput.value.trim().length===0;
});
composer.addEventListener('submit', (e)=>{ e.preventDefault(); sendMessage(); });
messagesEl.addEventListener('scroll', ()=>{
  followEnd = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
});
// The keyboard of a phone makes the chat smaller: keep the newest message in view
new ResizeObserver(()=>{ if(followEnd) messagesEl.scrollTop = messagesEl.scrollHeight; }).observe(messagesEl);
document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) keepName(); });
// Logged out or another name taken in a second tab: do the same here
window.addEventListener('storage', (e)=>{ if(e.key==='name' && currentName) location.reload(); });

db.ref('.info/connected').on('value', snap => {
  online = snap.val() === true;
  if(online && everOnline) keepName();
  liveChip.textContent = online ? 'LIVE' : (everOnline ? 'OFFLINE' : 'CONNECTING');
  liveChip.classList.toggle('live', online);
  everOnline = everOnline || online;
  say();
});

// Boot
document.addEventListener('DOMContentLoaded', async () => {
  setTheme(localStorage.getItem('theme'));
  // splash -> shell
  const name = localStorage.getItem('name');
  await Promise.all([wait(900), name && joinAs(name)]);
  showShell();
  if(!currentName && join.hidden) showJoin();
  setInterval(keepName, SIGN_OF_LIFE);
  // update clock on right pane, and "Today" at midnight
  setInterval(()=>{ tick(); render(); }, 30_000);
});
