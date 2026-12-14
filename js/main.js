// =========================================================
//  にゃんこ渋滞フィーバー：画面操作・進行管理（ロジック⇔描画のつなぎ）
// =========================================================
import { Game, generateLevel, rng as mulberry32, MAX_SLOTS, VIP, difficultyLabel } from './logic.js';
import { View, COLORS } from './render.js';

/* ---------- セーブ ---------- */
const SAVE_KEY='nyanjam_v2';
const today=()=>{const d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();};
let S=load();
function load(){
  let s=null;try{s=JSON.parse(localStorage.getItem(SAVE_KEY));}catch(e){}
  const def={lv:1,coins:0,items:{slot:2,vip:2,shuffle:2},login:{last:'',day:0},quests:{date:'',list:[],bonus:false},stats:{clears:0,fish:0,cats:0},sound:true,tutorial:false};
  if(!s)return def;
  return Object.assign(def,s,{items:Object.assign(def.items,s.items||{}),stats:Object.assign(def.stats,s.stats||{})});
}
function save(){try{localStorage.setItem(SAVE_KEY,JSON.stringify(S));}catch(e){}}

/* ---------- ログボ・クエスト ---------- */
const LOGIN_REWARDS=[
  {coins:50},{shuffle:1},{slot:1},{coins:100},{vip:1},{slot:2},{slot:2,vip:2,shuffle:2,coins:200}
];
const QUEST_POOL=[
  {id:'clear',  text:n=>`ステージを${n}回クリア`, goal:3,  reward:{slot:1}},
  {id:'fish',   text:n=>`乗客の猫を${n}匹のせる`,     goal:400,reward:{shuffle:1}},
  {id:'cats',   text:n=>`満員の車を${n}台送り出す`, goal:30, reward:{vip:1}},
  {id:'noitem', text:n=>`アイテムなしで${n}回クリア`,goal:2,reward:{coins:80}},
  {id:'item',   text:n=>`アイテムを${n}回使う`,   goal:2,  reward:{coins:50}},
  {id:'streak', text:n=>`失敗せずに${n}連続クリア`,goal:3, reward:{slot:1,vip:1}},
];
const QUEST_BONUS={slot:1,vip:1,shuffle:1,coins:100};
function rewardText(r){const a=[];if(r.coins)a.push('🪙'+r.coins);if(r.slot)a.push('🅿️×'+r.slot);if(r.vip)a.push('🏗️×'+r.vip);if(r.shuffle)a.push('🎨×'+r.shuffle);return a.join(' ');}
function grant(r){for(const k in r){if(k==='coins')S.coins+=r[k];else S.items[k]=(S.items[k]||0)+r[k];}save();refreshHud();}
function ensureQuests(){
  const t=today();
  if(S.quests.date===t)return;
  const seed=t.split('-').reduce((a,b)=>a*31+ +b,7);const rnd=mulberry32(seed);
  const pool=[...QUEST_POOL].sort(()=>rnd()-0.5).slice(0,3);
  S.quests={date:t,list:pool.map(q=>({id:q.id,prog:0,claimed:false})),bonus:false,streak:0};
  save();
}
function questDef(id){return QUEST_POOL.find(q=>q.id===id);}
function questEvent(id,n=1){
  ensureQuests();
  for(const q of S.quests.list){
    if(id==='fail'&&q.id==='streak'){if(q.prog<questDef('streak').goal)q.prog=0;continue;}
    if(q.id===id)q.prog=Math.min(questDef(id).goal,q.prog+n);
  }
  save();refreshHud();
}
function questClaimable(){ensureQuests();return S.quests.list.some(q=>!q.claimed&&q.prog>=questDef(q.id).goal)||(!S.quests.bonus&&S.quests.list.every(q=>q.claimed));}


/* ---------- サウンド（WebAudioで合成） ---------- */
let AC=null;
function ac(){if(!AC){try{AC=new (window.AudioContext||window.webkitAudioContext)();}catch(e){}}if(AC&&AC.state==='suspended')AC.resume();return AC;}
function tone(f0,f1,dur,type='sine',vol=0.12,delay=0){
  if(!S.sound)return;const a=ac();if(!a)return;const t=a.currentTime+delay;
  const o=a.createOscillator(),g=a.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(f1,t+dur);
  g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+0.015);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
  o.connect(g).connect(a.destination);o.start(t);o.stop(t+dur+0.05);
}
const SFX={
  go:()=>{tone(120,260,0.35,'sawtooth',0.05);tone(700,1100,0.1,'sine',0.08,0.02);},
  honk:()=>{tone(440,430,0.09,'square',0.05);tone(440,430,0.09,'square',0.05,0.13);},
  meow:()=>{tone(750,1150,0.1,'sine',0.09);tone(1150,620,0.2,'sine',0.09,0.09);},
  park:()=>tone(520,780,0.09,'triangle',0.08),
  pop:()=>tone(1100,1500,0.045,'sine',0.045),
  full:()=>{tone(880,1320,0.1,'triangle',0.09);tone(1320,1760,0.13,'triangle',0.09,0.08);},
  win:()=>[523,659,784,1047].forEach((f,i)=>tone(f,f,0.2,'triangle',0.11,i*0.12)),
  fail:()=>[392,330,262].forEach((f,i)=>tone(f,f*0.97,0.24,'triangle',0.11,i*0.16)),
  item:()=>tone(600,1200,0.15,'sine',0.1),
};

/* ---------- 進行 ---------- */
const $=id=>document.getElementById(id);
const cv=$('cv');
const view=new View(cv);
let game=null,over=false,vipMode=false,boardTimer=0,fishBuf=0;
function startLevel(lv){
  game=new Game(generateLevel(lv));view.load(game);over=false;setVip(false);boardTimer=0.6;refreshHud();
}
function setVip(on){vipMode=on;view.vipMode=on;$('vipHint').style.display=on?'block':'none';refreshHud();}
const ev={left:id=>game.leftBoard(id)};

function modalOpen(){return !$('modal').classList.contains('hidden');}
cv.addEventListener('pointerdown',e=>{
  ac();
  if(!game||over||modalOpen()||!view.introDone())return;
  const pts=view.pick(e.clientX,e.clientY);if(!pts.length)return;
  // 駐車場
  const low=pts[pts.length-1],si=view.slotPick(low.x,low.z);
  if(si>=0){if(si!==VIP&&si>=game.open)tryItem('slot');else if(si===VIP&&game.slots[VIP]<0)tryItem('vip');return;}
  // 車
  let v=null;for(const p of pts){v=game.vehicleAt(p.x,p.z);if(v)break;}
  if(!v||view.isAnimating(v.id))return;   // 動いている車は触れない（誤操作防止）
  if(vipMode){
    const r=game.lift(v.id);if(!r){toast('空いている駐車場がないよ');return;}
    useItem('vip');setVip(false);SFX.meow();
    view.liftOut(v.id,r.slot,()=>{game.arrived(v.id);SFX.park();});return;
  }
  const r=game.tap(v.id);
  if(r.type==='blocked'){view.bump(v.id,r.dist,r.blocker);SFX.honk();}
  else if(r.type==='nolot'){view.slotShake=1;toast('駐車場がいっぱい！');SFX.honk();}
  else if(r.type==='go'){SFX.go();SFX.meow();view.driveOut(v.id,r.slot,()=>{game.arrived(v.id);SFX.park();});}
});

let last=performance.now();
function loop(now){
  const dt=Math.min(0.05,(now-last)/1000);last=now;
  if(game){
    view.update(dt,ev);
    if(!over){
      for(const e of game.update(dt)){
        if(e.type!=='board')continue;
        view.boardPassenger(e,()=>{
          const full=game.boarded(e.id);SFX.pop();S.stats.fish++;fishBuf++;
          if(full){game.depart(e.id);SFX.full();view.depart(e.id,()=>{game.departed(e.id);S.stats.cats++;questEvent('cats');});}
        });
      }
    }
    if(fishBuf>=10){questEvent('fish',fishBuf);fishBuf=0;}
    if(!over){const st=game.status();if(st==='win'){over=true;setTimeout(onWin,500);}else if(st==='fail'){over=true;setTimeout(onFail,500);}}
    view.render();
    $('progFill').style.width=(game.progress()*100).toFixed(1)+'%';
    $('progText').textContent=game.qi+' / '+game.total;
  }
  requestAnimationFrame(loop);
}

/* ---------- アイテム ---------- */
function useItem(k){S.items[k]--;game.itemsUsed=true;questEvent('item');save();refreshHud();SFX.item();}
function tryItem(k){
  if(!game||over)return;
  if(k==='vip'&&vipMode){setVip(false);return;}
  if((S.items[k]||0)<=0){toast('アイテムがないよ（ログボ・クエスト・ショップで入手）');return;}
  if(k==='slot'){if(!game.addSlot()){toast('これ以上増やせないよ');return;}useItem('slot');toast('駐車場を1つ追加！');}
  else if(k==='vip'){if(!game.canLift()){toast('空いている駐車場がないよ');return;}if(!game.vehicles.some(v=>v.state==='board')){toast('盤面に車がないよ');return;}setVip(true);}
  else if(k==='shuffle'){const ch=game.shuffleColors();if(!ch.length){toast('入れ替えられる車がないよ');return;}ch.forEach(id=>view.setColor(id));useItem('shuffle');toast('車の色をシャッフル！');}
}
document.querySelectorAll('.item[data-item]').forEach(b=>b.addEventListener('click',()=>{ac();tryItem(b.dataset.item);}));
$('btnRetry').addEventListener('click',()=>{ac();if(!game)return;
  modal(`<h2>やり直す？</h2><p>このステージを最初からやり直します。</p><div class="row"><button class="btn sub" onclick="closeModal()">やめる</button><button class="btn" onclick="closeModal();startLevel(S.lv)">やり直す</button></div>`);});

/* ---------- クリア・失敗 ---------- */
function onWin(){
  SFX.win();
  const coins=20+game.lv*2;S.coins+=coins;
  S.stats.clears++;questEvent('clear');questEvent('streak');if(!game.itemsUsed)questEvent('noitem');
  const cleared=game.lv;S.lv=cleared+1;
  let extra=null;if(cleared%5===0){extra={slot:1,vip:1,shuffle:1};grant(extra);}
  save();refreshHud();
  modal(`<div class="big">😻</div><h2>Lv ${cleared} クリア！</h2><p>渋滞解消！みんな乗れたよ<br><span class="reward">🪙 ${coins}</span>${extra?'<br>5ステージごとボーナス<br><span class="reward">'+rewardText(extra)+'</span>':''}</p>
  <button class="btn green" onclick="closeModal();startLevel(S.lv)">つぎへ ▶</button>`);
}
function onFail(){
  SFX.fail();questEvent('fail');
  const can=game.open<MAX_SLOTS;
  modal(`<div class="big">🙀</div><h2>駐車場がいっぱい…</h2><p>ループの猫が乗れる車がないよ。</p>
   ${can?`<button class="btn green" ${S.items.slot>0?'':'disabled'} onclick="continueWith('item')">🅿️ 駐車場を追加して続ける（所持 ${S.items.slot}）</button>
   <button class="btn" ${S.coins>=60?'':'disabled'} onclick="continueWith('coin')">🪙60 で駐車場を追加して続ける</button>`:''}
   <button class="btn sub" onclick="closeModal();startLevel(S.lv)">🔄 やり直す</button>`);
}
function continueWith(how){
  if(how==='item'){if(S.items.slot<=0)return;S.items.slot--;questEvent('item');}else{if(S.coins<60)return;S.coins-=60;}
  game.itemsUsed=true;game.addSlot();over=false;save();refreshHud();closeModal();
}

/* ---------- UI ---------- */
function refreshHud(){
  $('lvNum').textContent=game?game.lv:S.lv;$('diff').textContent=difficultyLabel(game?game.lv:S.lv);$('coinNum').textContent=S.coins;
  document.querySelectorAll('.item[data-item]').forEach(b=>{const n=S.items[b.dataset.item]||0;b.querySelector('.cnt').textContent=n;b.classList.toggle('empty',n<=0);b.classList.toggle('active',b.dataset.item==='vip'&&vipMode);});
  $('questDot').classList.toggle('on',questClaimable());
}
let toastT=0;function toast(m){const t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),1500);}
function modal(html){$('modalBox').innerHTML=html;$('modal').classList.remove('hidden');}
function closeModal(){$('modal').classList.add('hidden');}
function showLogin(fresh){
  const day=S.login.day;
  const ic=r=>Object.keys(r).length>2?'🎉':r.slot?'🅿️':r.vip?'🏗️':r.shuffle?'🎨':'🪙';
  const tiles=LOGIN_REWARDS.map((r,i)=>`<div class="${i+1<day?'got':''} ${i+1===day?'today':''}">${i+1}日目<b>${ic(r)}</b>${rewardText(r)}</div>`).join('');
  modal(`<h2>🎁 ログインボーナス</h2>${fresh?`<p>${day}日目のボーナスをゲット！<br><span class="reward">${rewardText(LOGIN_REWARDS[day-1])}</span></p>`:'<p>毎日ログインでアイテムがもらえるよ</p>'}<div class="cal">${tiles}</div><button class="btn" onclick="closeModal();afterLogin()">OK</button>`);
}
let afterLoginCb=null;function afterLogin(){if(afterLoginCb){const f=afterLoginCb;afterLoginCb=null;f();}}
function checkLogin(){const t=today();if(S.login.last===t)return false;S.login.day=S.login.day%7+1;S.login.last=t;grant(LOGIN_REWARDS[S.login.day-1]);save();return true;}
function showQuests(){
  ensureQuests();
  const rows=S.quests.list.map((q,i)=>{const d=questDef(q.id),done=q.prog>=d.goal;
    return `<div class="q"><div style="flex:1"><div class="t">${d.text(d.goal)}</div><div class="bar"><i style="width:${q.prog/d.goal*100}%"></i></div><div class="r">${q.prog}/${d.goal}　報酬 ${rewardText(d.reward)}</div></div>
    <button ${done&&!q.claimed?'':'disabled'} onclick="claimQuest(${i})">${q.claimed?'受取済':'受取'}</button></div>`;}).join('');
  const all=S.quests.list.every(q=>q.claimed);
  modal(`<h2>📜 デイリークエスト</h2><p style="font-size:13px">毎日0時に入れ替わるよ</p>${rows}
   <div class="q"><div style="flex:1"><div class="t">ぜんぶ達成ボーナス</div><div class="r">報酬 ${rewardText(QUEST_BONUS)}</div></div><button ${all&&!S.quests.bonus?'':'disabled'} onclick="claimBonus()">${S.quests.bonus?'受取済':'受取'}</button></div>
   <button class="btn sub" onclick="closeModal()">とじる</button>`);
}
function claimQuest(i){const q=S.quests.list[i],d=questDef(q.id);if(q.claimed||q.prog<d.goal)return;q.claimed=true;grant(d.reward);SFX.item();toast(rewardText(d.reward)+' ゲット！');showQuests();}
function claimBonus(){if(S.quests.bonus||!S.quests.list.every(q=>q.claimed))return;S.quests.bonus=true;grant(QUEST_BONUS);SFX.win();showQuests();}
const SHOP=[{k:'slot',ic:'🅿️',n:'駐車場+1',d:'ステージ中、駐車場を1台分ふやす',p:100},{k:'vip',ic:'🏗️',n:'VIPクレーン',d:'塞がれた車も1台つり上げてVIP駐車場へ',p:150},{k:'shuffle',ic:'🎨',n:'色シャッフル',d:'盤面の車の色を入れ替える',p:80}];
function showShop(){
  modal(`<h2>🛒 ショップ</h2><p>所持 🪙 ${S.coins}<br><small>コインはステージクリアでたまるよ</small></p>`+SHOP.map((s,i)=>`<div class="shop"><span class="ic">${s.ic}</span><div class="t">${s.n}（所持${S.items[s.k]}）<small>${s.d}</small></div><button ${S.coins>=s.p?'':'disabled'} onclick="buy(${i})">🪙${s.p}</button></div>`).join('')+`<button class="btn sub" onclick="closeModal()">とじる</button>`);
}
function buy(i){const s=SHOP[i];if(S.coins<s.p)return;S.coins-=s.p;S.items[s.k]++;save();refreshHud();SFX.item();showShop();}
function showMenu(){
  modal(`<h2>⚙️ 設定</h2>
   <button class="btn sub" onclick="toggleSound()">🔊 サウンド：${S.sound?'ON':'OFF'}</button>
   <button class="btn sub" onclick="showHelp()">❓ あそびかた</button>
   <p style="font-size:13px">クリア ${S.stats.clears}回 / 乗せた猫 ${S.stats.fish}匹 / 送り出した車 ${S.stats.cats}台</p>
   <button class="btn sub" style="color:#e03131" onclick="confirmReset()">データをリセット</button>
   <button class="btn" onclick="closeModal()">とじる</button>`);
}
function toggleSound(){S.sound=!S.sound;save();showMenu();}
function confirmReset(){modal(`<h2>本当にリセット？</h2><p>レベル・アイテム・コインがすべて消えます。</p><div class="row"><button class="btn sub" onclick="showMenu()">やめる</button><button class="btn" style="background:#e03131;box-shadow:0 3px 0 #a61e1e" onclick="resetData()">リセット</button></div>`);}
function resetData(){try{localStorage.removeItem(SAVE_KEY);}catch(e){}location.reload();}
function showHelp(cb){
  modal(`<h2>あそびかた</h2><div class="big">🚌🐱</div>
   <p style="text-align:left;font-size:14px">① 猫の車をタップすると、<b>屋根の矢印の向き</b>に走り出すよ。<br>
   ② 前に車がいるとぶつかって戻ってくる。<b>出られる車から順番に</b>動かして渋滞をほどこう。<br>
   ③ 外に出た車は道路を回って<b>駐車場</b>へ。中央のループをグルグル回る猫のうち、<b>のりばの正面に来た同じ色の猫</b>だけが乗るよ（8・12・20人乗り）。左上の列がなくなったら右上の列がループに入るよ。<br>
   ④ 満員になった車は出発して駐車場が空く。<br>
   ⑤ 駐車場が全部うまって、ループの猫がどの車にも乗れないと失敗！</p>
   <p style="text-align:left;font-size:13px">🅿️駐車場+1：枠をふやす　🏗️VIPクレーン：塞がれた車も1台つり上げる　🎨色シャッフル：盤面の車の色を入れ替え<br>アイテムはログインボーナス・デイリークエスト・ショップで手に入るよ。</p>
   <button class="btn" onclick="closeModal();${cb?'afterLogin()':''}">はじめる</button>`);
}
$('btnLogin').onclick=()=>{ac();showLogin(false);};
$('btnQuest').onclick=()=>{ac();showQuests();};
$('btnShop').onclick=()=>{ac();showShop();};
$('btnMenu').onclick=()=>{ac();showMenu();};
Object.assign(window,{closeModal,startLevel,continueWith,claimQuest,claimBonus,buy,showMenu,showHelp,showShop,showQuests,confirmReset,resetData,toggleSound,afterLogin,S});

/* ---------- 起動 ---------- */
ensureQuests();startLevel(S.lv);requestAnimationFrame(loop);
$('loading').remove();
const fresh=checkLogin();
if(!S.tutorial){S.tutorial=true;save();if(fresh)afterLoginCb=()=>showLogin(true);showHelp(true);}
else if(fresh)showLogin(true);
setInterval(()=>{if(checkLogin()&&!modalOpen())showLogin(true);ensureQuests();refreshHud();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&checkLogin())showLogin(true);});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
window.__dbg={get game(){return game},view,startLevel};
