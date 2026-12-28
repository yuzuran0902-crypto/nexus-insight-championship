import { setupRooms, startParticipant } from './rooms.js';
import { createRevealAudio, flipDuration, renderOddsBoard, renderReveal, spinOdds } from './reveal.js';
import { allTeamsAnswered, lockOdds, oddsAwards, oddsDefaults, payoutFor } from './odds.js';
import { isSolo, makeSoloSlots, predictionSlots, soloLimit } from './game-mode.js';

const KEY='nexus-insight-v1', channel=('BroadcastChannel'in window)?new BroadcastChannel('nexus-insight'):null;
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const baseMembers=[['🫁','ちへど'],['🐹','ハム'],['🚽','おべんじょ'],['🦷','奥歯'],['📺','ティーバー'],['⚔️','カタナ'],['🐑','ノマド'],['🪄','ぼるで'],['❤️‍🔥','ハスラー'],['🔏','エラー'],['🚀','ムッタ'],['🐰','あふち'],['💭','あとも'],['🍭','がるち'],['✈️','ハフ'],['🩲','おぱんちゅ'],['🪭','あかね'],['🗺️','フィー'],['🖱️','ワース'],['🍆','なすら'],['','かずよ'],['','コッシー'],['','のの'],['','おた'],['','きさき']].map((x,i)=>({id:`m${i+1}`,emoji:x[0],name:x[1],order:i+1}));
const qs=[['日常・遊び','一緒に旅行に行くなら誰？'],['日常・遊び','1週間ルームシェアするなら誰？'],['日常・遊び','一緒にテーマパークに行くなら誰？'],['日常・遊び','一緒にゲームをするなら誰？'],['日常・遊び','一緒にカラオケに行くなら誰？'],['日常・遊び','一緒にドライブするなら誰？'],['非日常・冒険','無人島に連れていくなら誰？'],['非日常・冒険','ゾンビが発生したら、合流したいのは誰？'],['非日常・冒険','RPGの世界で冒険の仲間にするなら誰？'],['非日常・冒険','逃走中に出場するなら、誰と行動したい？'],['非日常・冒険','世界一周旅行に連れていくなら誰？'],['非日常・冒険','宇宙旅行に連れていくなら誰？'],['能力・役割','一緒に会社を立ち上げるなら誰？'],['能力・役割','自分の結婚式の司会を任せるなら誰？'],['能力・役割','自分の子どもの家庭教師を任せるなら誰？'],['能力・役割','一緒に漫才コンビを組むなら誰？'],['能力・役割','文化祭で一緒に出店するなら誰？'],['能力・役割','謎解き大会でチームを組むなら誰？'],['好奇心・関係性','1日だけ入れ替わってみたいのは誰？'],['好奇心・関係性','脳内を覗いてみたいのは誰？'],['好奇心・関係性','子どもの頃の姿を見てみたいのは誰？'],['好奇心・関係性','10年後の姿が気になるのは誰？'],['好奇心・関係性','もっと話してみたいメンバーは誰？'],['好奇心・関係性','新しい趣味を教えてもらうなら誰？'],['クセの強い妄想','自分が犬になったら、誰に飼われたい？'],['クセの強い妄想','自分が幽霊になったら、誰の家に住み着きたい？'],['クセの強い妄想','宇宙人に地球人代表として紹介するなら誰？'],['クセの強い妄想','宝くじで1億円当たったら、誰に報告したい？'],['クセの強い妄想','自分の人生を映画化するなら、自分役を演じてほしいのは誰？'],['クセの強い妄想','自分の偽物が現れたら、見破ってくれそうなのは誰？']].map((x,i)=>({id:`q${i+1}`,category:x[0],text:x[1],enabled:true}));
const defaults={members:baseMembers,questions:qs,settings:{rounds:5,time:60,absent:false,repeatTarget:false,repeatQuestion:false,...oddsDefaults,bgm:true,sfx:true,animations:true},game:null};
let data=load(), page=new URLSearchParams(location.search).get('view')||'home', tick=null;
function load(){try{return Object.assign(structuredClone(defaults),JSON.parse(localStorage.getItem(KEY)||'{}'))}catch{return structuredClone(defaults)}}
const revealAudio=createRevealAudio();
let observedReveal=null;
let flipRank;
let revealUnlockAt=0;
let lastSaved=localStorage.getItem(KEY);

function save(){
  const game=data.game;
  if(game&&!game.odds&&!game.scored&&(isAnswerPhase(game)||game.phase==='reveal')){
    const locked=lockOdds(predictionSlots(game),data.settings);
    if(locked){
      game.odds={...locked,id:crypto.randomUUID()};
      game.timerRunning=false;
    }
  }
  lastSaved=JSON.stringify(data);
  localStorage.setItem(KEY,lastSaved);
  channel?.postMessage({type:'sync'});
}
function readSyncedGame(){
  const raw=localStorage.getItem(KEY);
  if(raw===lastSaved)return;
  lastSaved=raw;
  data=load();
  render();
}
channel?.addEventListener('message',readSyncedGame);
window.addEventListener('storage',event=>{if(event.key===KEY)readSyncedGame()});

function animateReveal(){
  return data.settings.animations!==false&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function observeReveal(){
  const game=G();
  flipRank=undefined;
  if(!game||game.phase!=='reveal'){
    observedReveal=null;
    return;
  }
  const key=game.answerSession??`${game.round}/${game.target}/${game.question}`;
  if(observedReveal?.key===key&&game.revealed>observedReveal.count){
    const rank=4-game.revealed;
    const animate=animateReveal();
    if(animate)flipRank=rank;
    if(page==='game'&&data.settings.sfx!==false)revealAudio.play(rank,animate);
  }
  observedReveal={key,count:game.revealed};
}
function revealIsBusy(){
  return Date.now()<revealUnlockAt;
}
function revealNext(){
  const game=G();
  if(game.phase!=='reveal'||game.revealed>=3||revealIsBusy())return;
  const duration=animateReveal()?flipDuration:0;
  revealUnlockAt=Date.now()+duration;
  game.revealed++;
  save();
  render();
  if(duration)setTimeout(()=>{
    if(page!=='host'||G()?.phase!=='reveal'||revealIsBusy())return;
    if(G().revealed<3){
      const next=$('[data-reveal]');
      if(next)next.disabled=false;
    }else{
      const scores=$('[data-next-phase]');
      if(scores)scores.disabled=false;
    }
  },duration);
}
function bindRevealAudio(){
  const button=$('[data-reveal-audio]');
  if(!button||button.disabled)return;
  button.onclick=async()=>{
    try{
      if(await revealAudio.enable()){
        button.textContent='効果音 ON';
        button.disabled=true;
        return;
      }
    }catch{}
    toast('効果音を有効にできませんでした');
  };
}
function toast(t){const el=$('#toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),1600)}
const M=id=>data.members.find(m=>m.id===id), Q=id=>data.questions.find(q=>q.id===id), G=()=>data.game;
function memberCard(m,on=false,disabled=false){return `<button class="member ${on?'on':''} ${disabled?'disabled':''}" data-mid="${m.id}"><span class="emoji">${m.emoji||' '}</span>${esc(m.name)}</button>`}
function shell(body,cls=''){return `<main class="shell"><section class="panel ${cls}">${body}</section></main>`}
function paws(){return `<div class="paw-orbit">${'<span class="paw">🐾</span>'.repeat(6)}</div>`}
function go(p){
  if(p==='setup'&&page!=='setup')setupState=createSetupState();
  page=p;
  render();
}
function render(){
  if(page==='join')return;
  observeReveal();
  clearInterval(tick);
  tick=null;
  const pages={home,setup,members:membersPage,questions:questionsPage,settings:settingsPage,
    help:helpPage,host:hostPage,game:gamePage,approval:approvalPage};
  $('#app').innerHTML=(Object.hasOwn(pages,page)?pages[page]:home)();
  const oddsBoard=$('.odds-board.is-settling');
  if(oddsBoard)spinOdds(oddsBoard);
  bind();
  bindMemberAdd();
  if(page==='setup')bindSetupSelection();
  if(page==='host')bindRoundControls();
  if(page==='game')bindRevealAudio();
  if(page==='host'&&G())bindHostSettings();
  if(page==='host'||page==='approval'){
    rooms.bind();
    void rooms.sync();
  }
}
function home(){return shell(`${paws()}<div class="brand"><div class="kicker">TEAM INSIGHT GAME</div><h1>NEXUS<br>洞察選手権</h1></div><div class="menu"><button class="btn primary" data-go="setup">NEW GAME</button><button class="btn" data-go="host" ${G()?'':'disabled'}>CONTINUE</button><button class="btn" data-go="questions">お題管理</button><button class="btn" data-go="members">メンバー管理</button><button class="btn" data-go="settings">設定</button><button class="btn" data-go="help">遊び方</button></div>`)}
function createSetupState(){
  return {step:1,mode:'team',selected:new Set(data.members.map(member=>member.id)),teamCount:4,teams:[]};
}
let setupState=createSetupState();
function setup(){
 if(setupState.step===1)return participantsSetup();
 if(setupState.step===4)return soloSetup();
 if(setupState.step===2)return shell(`<div class="topbar"><h2>チーム設定</h2><label class="field">チーム数<select id="teamCount">${[2,3,4,5,6].map(n=>`<option ${n===setupState.teamCount?'selected':''}>${n}</option>`).join('')}</select></label></div><div class="notice">加入順の近いメンバーをグループ化し、各チームへ均等に割り当てます。</div><div class="grid teams" style="margin:18px 0">${Array.from({length:setupState.teamCount},(_,i)=>`<label class="field">チーム ${i+1}<input class="teamname" value="${esc(setupState.teams[i]?.name||`TEAM ${String.fromCharCode(65+i)}`)}"><input class="teamcolor" type="color" value="${setupState.teams[i]?.color||['#ff6fb1','#65ce87','#f0c934','#8b70d6','#55bfe5','#f08a55'][i]}"></label>`).join('')}</div><div class="topbar"><button class="btn" data-setup-back>戻る</button><button class="btn primary" data-make-teams>加入順バランス抽選</button></div>`);
 return shell(`<div class="topbar"><div><h2>TEAM COMPLETE!</h2><small>クリックで次のチームへ移動。ドラッグ＆ドロップでも調整できます。</small></div><button class="btn small" data-remake>再抽選</button></div><div class="grid teams">${setupState.teams.map((t,ti)=>`<div class="team" data-team-index="${ti}" style="--team:${t.color}"><h3>${esc(t.name)}</h3>${t.members.map(id=>memberCard(M(id)).replace('<button','<button draggable="true" data-from="'+ti+'"')).join('')}</div>`).join('')}</div><div class="form-grid" style="margin:18px 0"><label class="field">出題数<input id="rounds" type="number" min="1" max="30" value="${data.settings.rounds}"></label><label class="field">制限時間<select id="time">${[0,30,60,90,120].map(n=>`<option value="${n}" ${n===data.settings.time?'selected':''}>${n?n+'秒':'無制限'}</option>`).join('')}</select></label></div>${data.settings.rounds>setupState.selected.size||data.settings.rounds>data.questions.filter(q=>q.enabled).length?'<div class="notice">重複禁止のままでは出題数が候補数を超えています。設定を見直してください。</div>':''}<div class="topbar"><button class="btn" data-setup-back>戻る</button><button class="btn primary" data-start-game>GAME START!</button></div>`)}
function balanced(ids,n){const sorted=ids.map(M).sort((a,b)=>a.order-b.order),out=Array.from({length:n},()=>[]);for(let i=0;i<sorted.length;i+=n){let slots=[...Array(n).keys()].sort(()=>Math.random()-.5);sorted.slice(i,i+n).forEach((m,j)=>out[slots[j]].push(m.id))}return out}
function participantsSetup(){
  const solo=setupState.mode==='solo';
  const members=[...data.members].sort((a,b)=>a.order-b.order);
  const count=setupState.selected.size;
  return shell(`<div class="topbar"><h2>参加メンバー</h2><span><b>${count}</b> 人参加</span></div>
    <div class="stack" aria-label="対戦形式">
      <button class="btn small ${solo?'':'primary'}" data-mode="team" aria-pressed="${!solo}">チーム戦</button>
      <button class="btn small ${solo?'primary':''}" data-mode="solo" aria-pressed="${solo}">個人戦</button>
    </div>
    ${solo?`<p>4〜${soloLimit}人で対戦します。全員が1回ずつ出題対象になります。${members.length<soloLimit?' 名前は設定から追加できます。':''}</p>`:''}
    <div class="stack solo-select-actions"><button class="btn small" data-all="1">${solo&&members.length>soloLimit?`先頭${soloLimit}人を選択`:'全員選択'}</button><button class="btn small" data-all="0">全解除</button></div>
    <div class="grid members" style="margin:16px 0">${members.map(member=>memberCard(member,setupState.selected.has(member.id),solo&&count>=soloLimit&&!setupState.selected.has(member.id))).join('')}</div>
    <div class="topbar"><button class="btn" data-go="home">戻る</button><button class="btn primary" data-setup-next ${count>=4?'':'disabled'}>${solo?'個人戦の設定へ':'チーム設定へ'}</button></div>`);
}
function soloSetup(){
  const players=[...setupState.selected].map(M).filter(Boolean);
  return shell(`<div class="topbar"><h2>個人戦</h2><strong>${players.length} 人参加</strong></div>
    <p>全 ${players.length} ラウンド。出題対象の1人が正解を入力し、残りの ${players.length-1} 人が予想します。</p>
    <div class="grid members solo-setup-roster">${players.map(player=>`<div class="member">${answerName(player.id)}</div>`).join('')}</div>
    <label class="field solo-time">制限時間<select id="time">${[0,30,60,90,120].map(n=>`<option value="${n}" ${n===data.settings.time?'selected':''}>${n?n+'秒':'無制限'}</option>`).join('')}</select></label>
    <div class="topbar"><button class="btn" data-solo-back>戻る</button><button class="btn primary" data-start-game>GAME START!</button></div>`);
}
function bindSetupSelection(){
  document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{
    const mode=button.dataset.mode;
    if(mode===setupState.mode)return;
    setupState.mode=mode;
    if(mode==='solo'&&setupState.selected.size>soloLimit)setupState.selected.clear();
    render();
  });
  document.querySelectorAll('[data-all]').forEach(button=>button.onclick=()=>{
    const ordered=[...data.members].sort((a,b)=>a.order-b.order);
    const count=setupState.mode==='solo'?soloLimit:ordered.length;
    setupState.selected=new Set(button.dataset.all==='1'?ordered.slice(0,count).map(member=>member.id):[]);
    render();
  });
  const next=$('[data-setup-next]');
  if(next)next.onclick=()=>{
    setupState.step=setupState.mode==='solo'?4:2;
    render();
  };
  const back=$('[data-solo-back]');
  if(back)back.onclick=()=>{
    setupState.step=1;
    render();
  };
}
function newGame(){
  const solo=setupState.mode==='solo';
  const players=[...setupState.selected].map(M).filter(Boolean);
  if(solo&&(players.length<4||players.length>soloLimit))return;
  const time=+$('#time').value;
  const rounds=solo?players.length:+$('#rounds').value;
  const entries=solo?makeSoloSlots(players):setupState.teams;
  if(!solo)data.settings.rounds=rounds;
  data.settings.time=time;
  data.game={mode:setupState.mode,participants:players.map(member=>member.id),
    teams:entries.map((entry,i)=>({...entry,score:0,answers:[],stats:{hits:0,perfect:0,trifecta:0,bestRise:0},rank:i+1})),
    round:1,totalRounds:rounds,phase:'target',target:null,question:null,truth:[],revealed:0,timeLeft:time,
    timerRunning:false,usedTargets:[],usedQuestions:[],history:[],scored:false};
  save();
  page='host';
  render();
  setTimeout(()=>window.open('./?view=game','nexus-game','width=1280,height=760'),200);
}
function gameHeader(){const g=G();return `<header class="stage-head ${isSolo(g)?'solo-stage-head':''}"><div class="round">ROUND ${g.round} / ${g.totalRounds}</div><div class="category">${phaseName(g.phase)}</div><div class="score-strip">${(isSolo(g)?rankTeams(g.teams).slice(0,3):g.teams).map(t=>`<span class="score-pill" style="--team:${t.color}">${esc(t.name)} ${t.score}pt</span>`).join('')}</div></header>`}
function phaseName(p){return ({target:'対象者抽選',question:'お題抽選',truth:'洞察タイム',predict:'洞察タイム',reveal:'正解発表',summary:'ラウンド結果',final:'FINAL RESULT'})[p]||p}
function publicStage(){const g=G();if(!g)return `<div><h2>進行中のゲームはありません</h2></div>`;if(g.phase==='target')return `<div><div class="kicker">今回のターゲット</div>${g.target?`<div class="target">${M(g.target).emoji||'👤'}</div><div class="target-name">${esc(M(g.target).name)}</div>`:`<div class="target">🎰</div><div class="target-name">抽選スタンバイ</div>`}</div>`;if(g.phase==='question')return `<div>${g.question?`<span class="category">${esc(Q(g.question).category)}</span><div class="question">${esc(M(g.target).name)}なら…<br>${esc(Q(g.question).text)}</div><h2>本人が選ぶTOP3を予想せよ！</h2>`:`<div class="target">🎴</div><div class="target-name">お題抽選</div>`}</div>`;if(isAnswerPhase(g)&&g.odds)return oddsStage(g);if(isAnswerPhase(g))return `<div><div class="target-name">${labelForTarget(g)}</div><div class="question">${esc(Q(g.question).text)}</div><div class="timer ${g.timeLeft<=10?'danger':g.timeLeft<=30?'warn':''}">${g.timeLeft===0&&!data.settings.time?'∞':fmt(g.timeLeft)}</div><div class="ready-grid"><div class="ready ${truthLocked(g)?'on':''}">${truthLocked(g)?'✓ ':''}本人回答</div>${predictionSlots(g).map(t=>`<div class="ready ${t.answers.length===3?'on':''}">${t.answers.length===3?'✓ ':''}${esc(t.name)}</div>`).join('')}</div></div>`;if(g.phase==='reveal')return renderReveal(g,M,flipRank);if(g.phase==='summary')return `<div style="width:100%"><h2>ROUND ${g.round} RESULT</h2>${ranking(g.teams)}</div>`;return finalStage(g)}
function ranking(teams){const sorted=rankTeams(teams);return `<div class="rank-list">${sorted.map((t,i)=>`<div class="rank-row" style="--team:${t.color}"><span>${rankOf(sorted,t)}位</span><span>${esc(t.name)}</span><strong>${t.score} pt</strong></div>`).join('')}</div>`}
function finalStage(g){const sorted=rankTeams(g.teams),winner=sorted.filter(t=>t.score===sorted[0].score),records=oddsAwards(g.history),max=k=>Math.max(...g.teams.map(t=>t.stats[k])),award=(k,n)=>max(k)>0?`<span class="category">${n}: ${g.teams.filter(t=>t.stats[k]===max(k)).map(t=>esc(t.name)).join('・')}</span>`:'';return `<div class="confetti"></div><div style="width:100%"><div class="kicker">FINAL RESULT</div><h1 class="hero-title">${winner.map(t=>esc(t.name)).join(' & ')}</h1><h2>🏆 NEXUS 洞察王 🏆</h2><div class="stack" style="justify-content:center;margin:10px">${award('perfect','三連単王')}${award('trifecta','三連複王')}${award('bestRise','大逆転賞')}${renderOddsAwards(g.teams,records)}</div>${ranking(sorted)}</div>`}
function renderOddsAwards(teams, records){
  return [['solo','大穴王'],['highest','高配当王'],['contrarian','逆張り王']].map(([key,label])=>{
    const best=Math.max(0,...[...records.values()].map(record=>record[key]));
    if(!best)return '';
    const winners=teams.filter(team=>records.get(team.id)?.[key]===best);
    return `<span class="category">${label}　${winners.map(team=>esc(team.name)).join('・')}</span>`;
  }).join('');
}
let shownOdds;
function oddsStage(game){
  const animate=shownOdds!==game.odds.id&&animateReveal();
  shownOdds=game.odds.id;
  return renderOddsBoard(game,M,animate);
}
function gamePage(){
  const game=G();
  return shell(`${game?gameHeader():''}
    <section class="stage">${publicStage()}</section>
    <footer class="topbar"><span>共有用ゲーム画面</span><div class="stack">
      ${data.settings.sfx!==false?`<button class="btn small" data-reveal-audio ${revealAudio.enabled()?'disabled':''}>${revealAudio.enabled()?'効果音 ON':'効果音を有効にする'}</button>`:''}
      <button class="btn small" data-full>全画面</button>
    </div></footer>`,isSolo(game)?'game-panel solo-game-panel':'game-panel');
}
let showHostSettings=false;
let manualRound=null;

function usesManualEntry(game){
  return manualRound===(game.answerSession??game.round);
}

function hostPage(){
  const game=G();
  if(!game)return shell('<h2>保存されたゲームはありません</h2><button class="btn" data-go="home">ホームへ</button>');
  const drawing=game.phase==='target'||game.phase==='question';
  const pending=rooms.pendingCount();
  return shell(`<div class="topbar"><h2>司会者画面</h2><div class="stack">
    <button class="btn small" data-open-game>ゲーム画面を開く</button>
    <button class="btn small" data-go="home">ホーム</button>
    <a class="btn small approval-link" href="./?view=approval" target="_blank" rel="noopener" aria-label="参加承認を別タブで開く${pending?`（${pending}件）`:''}">
      <span aria-hidden="true">👥</span> 参加承認${pending?` <span class="approval-count">${pending}</span>`:''}
    </a>
    ${isSolo(game)?'':`<button class="btn small" data-host-settings aria-label="代表設定" aria-expanded="${showHostSettings}" aria-controls="host-settings">⚙</button>`}
  </div></div>
  <section id="host-settings" class="host-settings" ${showHostSettings&&!isSolo(game)?'':'hidden'}>
    <h3>チーム代表</h3>
    <div class="form-grid">${game.teams.map(team=>`<label class="field">${esc(team.name)}
      <select data-team-representative="${esc(team.id)}" ${team.members.length?'':'disabled'}>
        ${team.members.length?team.members.map(id=>`<option value="${esc(id)}" ${rooms.representative(team)===id?'selected':''}>${answerName(id)}</option>`).join(''):'<option>メンバーなし</option>'}
      </select></label>`).join('')}</div>
  </section>
  ${rooms.panel()}
  ${drawing?hostDrawPanel(game):`${gameHeader()}
    <div class="host-layout"><section class="stage">${hostStage(game)}</section><aside class="host-actions">${hostActions(game)}</aside></div>`}
  `,drawing?'host-draw-panel':'');
}

function approvalPage(){
  return shell(`<div class="topbar"><h2>参加承認</h2></div>${rooms.approvalPanel()}`,'approval-panel');
}

function hostDrawPanel(game){
  const drawingTarget=game.phase==='target';
  const target=M(game.target);
  const question=Q(game.question);
  const hasResult=Boolean(drawingTarget?target:question);
  const candidates=drawingTarget?targetPool(game):questionPool(game);
  const canDraw=candidates.length>0;
  const kind=drawingTarget?'対象者':'お題';
  return `<section class="host-draw" aria-labelledby="host-draw-title">
    <header class="host-draw-heading">
      <span class="round">ROUND ${game.round} / ${game.totalRounds}</span>
      <h3 id="host-draw-title">${kind}抽選</h3>
      ${!drawingTarget&&target?`<p class="host-draw-target">対象者 <strong>${answerName(target.id)}</strong></p>`:''}
    </header>
    <div class="host-draw-result ${hasResult?'is-ready':''}">
      ${hasResult
        ? drawingTarget
          ? `${target.emoji?`<span class="host-draw-icon" aria-hidden="true">${esc(target.emoji)}</span>`:''}<p class="host-draw-name">${esc(target.name)}</p>`
          : `<span class="category">${esc(question.category)}</span><p class="host-draw-question">${esc(question.text)}</p>`
        : `<p class="host-draw-empty">${canDraw?'抽選待ち':`抽選できる${kind}がありません。`}</p>`}
    </div>
    <div class="host-draw-controls">
      <button class="btn ${hasResult?'':'primary'}" ${drawingTarget?'data-draw-target':'data-draw-question'} ${canDraw?'':'disabled'}>${hasResult?'再抽選':`${kind}を抽選`}</button>
      ${hasResult?`<button class="btn primary" data-next-phase>${drawingTarget?'この人で決定':'このお題で決定'}</button>`:''}
    </div>
    ${canDraw?`<details class="manual-draw">
      <summary>${kind}を手動で選ぶ</summary>
      <label class="field">${kind}<select data-manual-pick>
        <option value="">候補を選択</option>
        ${candidates.map(entry=>`<option value="${esc(entry.id)}">${drawingTarget?answerName(entry.id):`${esc(entry.category)} · ${esc(entry.text)}`}</option>`).join('')}
      </select></label>
      <button class="btn small" data-apply-pick>選んだ${kind}を表示</button>
    </details>`:''}
  </section>`;
}

function bindHostSettings(){
  const settingsButton=$('[data-host-settings]');
  if(settingsButton)settingsButton.onclick=()=>{
    showHostSettings=!showHostSettings;
    const button=$('[data-host-settings]');
    button.setAttribute('aria-expanded',String(showHostSettings));
    $('#host-settings').hidden=!showHostSettings;
  };
  document.querySelectorAll('[data-team-representative]').forEach(select=>select.onchange=()=>{
    const game=G();
    const team=game.teams.find(entry=>entry.id===select.dataset.teamRepresentative);
    if(!team?.members.includes(select.value))return;
    game.representatives??={};
    game.representatives[team.id]=select.value;
    game.representativeEdits??={};
    game.representativeEdits[team.id]=crypto.randomUUID();
    save();
    render();
    toast('チーム代表を変更しました');
  });
  const manual=$('[data-toggle-manual]');
  if(manual)manual.onclick=()=>{
    const game=G();
    manualRound=usesManualEntry(game)?null:(game.answerSession??game.round);
    render();
  };
}

function teamRosters(game){
  return `<div class="host-roster">
    <h3>${labelForTarget(game)} · ${esc(Q(game.question)?.text)}</h3>
    <p class="host-truth-status">本人の回答 <strong class="host-team-status ${truthLocked(game)?'is-confirmed':''}">${truthLocked(game)?'確定！':'回答待ち'}</strong></p>
    <div class="host-roster-grid">${game.teams.map(team=>{
      const assigned=rooms.representative(team);
      const representative=rooms.actingRepresentative(team);
      const confirmed=team.answers.length===3;
      return `<section class="team roster-team" style="--team:${team.color}">
        <div class="roster-heading"><h4>${esc(team.name)}</h4>
          <strong class="host-team-status ${confirmed?'is-confirmed':''}" role="status">${confirmed?'確定！':'回答待ち'}</strong>
        </div>
        <ul>${team.members.map(id=>`<li>${answerName(id)} ${id===representative?`<span class="roster-rep">${id===assigned?'代表':'代理代表'}</span>`:''}</li>`).join('')}</ul>
        ${!confirmed&&!representative&&assigned===game.target?`<p class="roster-note">代理代表がいないため、必要に応じて司会者が入力してください。</p>`:''}
      </section>`;
    }).join('')}</div>
  </div>`;
}
function labelForTarget(g){
  const member=M(g.target);
  return member?esc([member.emoji,member.name].filter(Boolean).join(' ')):'';
}
function hostStage(g){
  if(!isAnswerPhase(g))return publicStage();
  if(g.odds&&!usesManualEntry(g))return oddsStage(g);
  if(!usesManualEntry(g))return isSolo(g)?soloStatus(g):teamRosters(g);
  const answers=currentAnswers(g);
  return `<div style="width:100%">
    <h3>${labelForTarget(g)} · ${esc(Q(g.question).text)}</h3>
    <div class="rank-slots">${[0,1,2].map(i=>`<div class="rank-slot"><span>${i+1}位</span><strong>${answerName(answers[i])}</strong></div>`).join('')}</div>
    <div class="grid members">${candidateMembers(g).map(m=>memberCard(m,answers.includes(m.id),inputLocked(g))).join('')}</div>
  </div>`;
}
function soloStatus(game){
  return `<div class="host-roster">
    <h3>${labelForTarget(game)} · ${esc(Q(game.question)?.text)}</h3>
    <p class="host-truth-status">本人の回答 <strong class="host-team-status ${truthLocked(game)?'is-confirmed':''}">${truthLocked(game)?'確定！':'回答待ち'}</strong></p>
    <ul class="solo-status">${predictionSlots(game).map(player=>`<li><strong>${esc(player.name)}</strong>
      <span class="host-team-status ${player.answers.length===3?'is-confirmed':''}">${player.answers.length===3?'確定！':'回答待ち'}</span>
    </li>`).join('')}</ul>
  </div>`;
}
let activeTeam=-1;
function isAnswerPhase(game){
  return game.phase==='truth'||game.phase==='predict';
}
function truthLocked(game){
  // A saved prediction phase from before parallel entry already had a confirmed answer.
  return game.truthConfirmed??(game.phase==='predict'&&game.truth.length===3);
}
function readyToReveal(game){
  return truthLocked(game)&&game.truth.length===3&&allTeamsAnswered(predictionSlots(game));
}
function currentAnswers(game){
  return activeTeam===-1?game.truth:game.teams[activeTeam].answers;
}
function answerName(id){
  const member=M(id);
  return member?esc([member.emoji,member.name].filter(Boolean).join(' ')):'—';
}
function candidateMembers(g){return (data.settings.absent?data.members:data.members.filter(m=>g.participants.includes(m.id))).filter(m=>m.id!==g.target)}
function hostActions(g){if(isAnswerPhase(g))return answerActions(g);if(g.phase==='reveal')return `<h3>正解発表</h3><button class="btn primary" data-reveal ${g.revealed>=3||revealIsBusy()?'disabled':''}>${g.revealed>=3?'全て発表済み':`${3-g.revealed}位をめくる`}</button><button class="btn" data-next-phase ${g.revealed>=3&&!revealIsBusy()?'':'disabled'}>得点・ランキングへ</button>${g.revealed===0&&g.odds?'<button class="btn" data-unlock-odds>回答確定を解除</button>':''}`;if(g.phase==='summary')return `<h3>ラウンド終了</h3><p>本人に選んだ理由を聞いてみましょう。</p><button class="btn primary" data-next-phase>${g.round>=g.totalRounds?'最終結果へ':'次のラウンドへ'}</button>${g.round>=g.totalRounds?'<button class="btn" data-add-round>ラウンドを追加</button>':''}<button class="btn danger" data-redo>このラウンドをやり直す</button>`;return `<h3>ゲーム終了</h3><button class="btn primary" data-rematch>同じメンバーでもう一度</button><button class="btn" data-add-round>ラウンドを追加</button><button class="btn" data-go="home">タイトルへ</button><button class="btn danger" data-new-reset>新しいゲーム</button>`}
function answerActions(game){
  const isTruth=activeTeam===-1;
  const locked=inputLocked(game);
  return `<h3>回答の進行</h3>
    <button class="btn small" data-toggle-manual>${usesManualEntry(game)?(game.odds?'オッズ表示に戻る':isSolo(game)?'回答状況に戻る':'チーム名簿に戻る'):'司会者が手入力する'}</button>
    ${game.odds?`<p class="host-team-status is-confirmed">投票締切！</p><button class="btn small" data-unlock-odds>回答確定を解除</button>`:''}
    ${usesManualEntry(game)?`
    <label class="field">入力先<select id="activeTeam">
      <option value="-1" ${isTruth?'selected':''}>本人の回答${truthLocked(game)?' ✓':''}</option>
      ${predictionSlots(game).map(team=>{const i=game.teams.indexOf(team);return `<option value="${i}" ${i===activeTeam?'selected':''}>${esc(team.name)}${team.answers.length===3?' ✓':''}</option>`}).join('')}
    </select></label>
    <div class="stack" style="margin:14px 0">
      <button class="btn small" data-reset-answer ${locked?'disabled':''}>回答リセット</button>
      ${isTruth?`<button class="btn" data-confirm-truth ${game.truth.length===3?'':'disabled'}>${locked?'本人の回答を修正':'本人の回答を確定'}</button>`:''}
    </div>`:''}
    ${!game.odds?`<div class="stack" style="margin:14px 0">
      <button class="btn small" data-timer>${game.timerRunning?'一時停止':'開始 / 再開'}</button>
      <button class="btn small" data-add-time>+30秒</button>
    </div>`:''}
    <button class="btn primary" data-next-phase ${readyToReveal(game)?'':'disabled'}>正解発表へ</button>`;
}
function targetPool(game){
  const members=game.participants.map(M).filter(Boolean);
  const unused=members.filter(member=>!game.usedTargets.includes(member.id));
  return (!isSolo(game)&&data.settings.repeatTarget)||!unused.length?members:unused;
}
function questionPool(game){
  const questions=data.questions.filter(question=>question.enabled);
  const unused=questions.filter(question=>!game.usedQuestions.includes(question.id));
  return data.settings.repeatQuestion||!unused.length?questions:unused;
}
function applyDraw(game, id){
  if(game.phase==='target')game.target=id;
  else if(game.phase==='question')game.question=id;
  else return;
  save();
  render();
}
function drawRandom(){
  const game=G();
  const pool=game.phase==='target'?targetPool(game):questionPool(game);
  if(pool.length)applyDraw(game,pool[Math.floor(Math.random()*pool.length)].id);
}
function resetRound(game){
  Object.assign(game,{phase:'target',target:null,question:null,truth:[],truthConfirmed:false,odds:null,
    revealed:0,timeLeft:data.settings.time,timerRunning:false,scored:false});
  for(const team of game.teams)team.answers=[];
}
function nextPhase(){
  const game=G();
  switch(game.phase){
    case 'target':
      if(!M(game.target))return;
      if(!game.usedTargets.includes(game.target))game.usedTargets.push(game.target);
      game.phase='question';
      break;
    case 'question':
      if(!Q(game.question))return;
      if(!game.usedQuestions.includes(game.question))game.usedQuestions.push(game.question);
      Object.assign(game,{phase:'predict',answerSession:crypto.randomUUID(),truthConfirmed:false,timeLeft:data.settings.time,timerRunning:false});
      activeTeam=-1;
      break;
    case 'truth':
    case 'predict':
      if(!readyToReveal(game))return;
      if(!game.odds){
        save();
        render();
        return;
      }
      Object.assign(game,{phase:'reveal',revealed:0,timerRunning:false});
      break;
    case 'reveal':
      if(game.revealed<3||revealIsBusy())return;
      scoreRound(game);
      game.phase='summary';
      break;
    case 'summary':
      if(game.round>=game.totalRounds)game.phase='final';
      else{
        game.round++;
        resetRound(game);
      }
      break;
  }
  save();
  render();
}
function inputLocked(game){
  return activeTeam===-1?truthLocked(game):Boolean(game.odds);
}
function chooseMember(id){
  const game=G();
  if(inputLocked(game))return;
  const answers=currentAnswers(game);
  const index=answers.indexOf(id);
  if(index>=0)answers.splice(index,1);
  else if(answers.length<3)answers.push(id);
  save();
  render();
}
function scoreRound(game){
  if(game.scored)return;
  game.odds??=lockOdds(predictionSlots(game),data.settings);
  if(!game.odds)return;
  const before=rankTeams(game.teams).map(team=>team.id);
  const results=predictionSlots(game).map(team=>{
    const result=payoutFor(game.truth,team.answers,game.odds);
    team.score+=result.points;
    team.stats.hits+=result.hits;
    team.stats.perfect+=Number(result.perfect);
    team.stats.trifecta+=Number(result.triple);
    team.last=result;
    return {id:team.id,answers:[...team.answers],...result};
  });
  const after=rankTeams(game.teams).map(team=>team.id);
  for(const team of game.teams)team.stats.bestRise=Math.max(team.stats.bestRise,before.indexOf(team.id)-after.indexOf(team.id));
  game.history.push({round:game.round,target:game.target,question:game.question,truth:[...game.truth],odds:game.odds,results});
  game.scored=true;
}
function bindRoundControls(){
  $('[data-apply-pick]')?.addEventListener('click',()=>{
    const game=G(), id=$('[data-manual-pick]').value;
    const pool=game.phase==='target'?targetPool(game):questionPool(game);
    if(pool.some(entry=>entry.id===id))applyDraw(game,id);
  });
  $('[data-unlock-odds]')?.addEventListener('click',()=>{
    const game=G();
    if(!game.odds||(game.phase==='reveal'&&game.revealed>0))return;
    if(!confirm(isSolo(game)?'全員の予想を解除し、入力し直しますか？':'全チームの回答を解除し、入力し直しますか？'))return;
    Object.assign(game,{phase:'predict',odds:null,answerSession:crypto.randomUUID(),revealed:0,timerRunning:false});
    for(const team of game.teams)team.answers=[];
    save();
    render();
  });
  $('[data-add-round]')?.addEventListener('click',()=>{
    const game=G();
    if(!['summary','final'].includes(game.phase)||game.round!==game.totalRounds)return;
    game.totalRounds++;
    game.round++;
    resetRound(game);
    save();
    render();
  });
  $('[data-rematch]')?.addEventListener('click',()=>{
    const game=G();
    if(game.phase!=='final')return;
    Object.assign(game,{round:1,totalRounds:isSolo(game)?game.participants.length:data.settings.rounds,history:[],usedTargets:[],usedQuestions:[]});
    for(const team of game.teams){
      Object.assign(team,{score:0,stats:{hits:0,perfect:0,trifecta:0,bestRise:0}});
      delete team.last;
    }
    resetRound(game);
    save();
    render();
  });
}
function rankTeams(ts){return [...ts].sort((a,b)=>b.score-a.score)}function rankOf(sorted,t){return sorted.findIndex(x=>x.score===t.score)+1}function fmt(s){return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`}
function startTimer(){const g=G();g.timerRunning=!g.timerRunning;save();render();if(g.timerRunning)runTick()}
function runTick(){
  if(tick||!data.settings.time||page!=='host')return;
  tick=setInterval(()=>{
    const game=G();
    if(!game?.timerRunning)return;
    game.timeLeft=Math.max(0,game.timeLeft-1);
    if(game.timeLeft===0){
      game.timerRunning=false;
      clearInterval(tick);
      tick=null;
      toast('TIME UP!');
    }
    save();
    if(!game.timerRunning)render();
  },1000);
}
function memberAddForm(){
  return `<section class="member-add" aria-labelledby="member-add-heading">
    <h3 id="member-add-heading">メンバーを追加</h3>
    <form class="member-add-form" data-member-add>
      <label class="field">名前<input name="name" maxlength="60" required autocomplete="off"></label>
      <label class="field">絵文字（任意）<input name="emoji" maxlength="32" autocomplete="off"></label>
      <button class="btn primary" type="submit">追加する</button>
    </form>
  </section>`;
}

function bindMemberAdd(){
  const form=$('[data-member-add]');
  if(!form)return;
  const nameField=form.elements.namedItem('name');
  nameField.oninput=()=>nameField.setCustomValidity('');
  form.onsubmit=event=>{
    event.preventDefault();
    const name=nameField.value.trim();
    if(!name){
      nameField.setCustomValidity('名前を入力してください。');
      nameField.reportValidity();
      return;
    }
    const emoji=form.elements.namedItem('emoji').value.trim();
    const order=data.members.reduce((highest, member)=>Math.max(highest,Number(member.order)||0),0)+1;
    data.members.push({id:`m${crypto.randomUUID()}`,name,emoji,order});
    save();
    render();
    $('[data-member-add] input[name="name"]')?.focus();
    toast(`${name}さんを追加しました`);
  };
}
function membersPage(){return shell(`<div class="topbar"><h2>メンバー管理</h2><button class="btn" data-go="home">戻る</button></div>${memberAddForm()}<table class="table"><thead><tr><th>加入順</th><th>絵文字</th><th>名前</th><th></th></tr></thead><tbody>${[...data.members].sort((a,b)=>a.order-b.order).map(m=>`<tr><td><input data-edit-member="order" data-id="${m.id}" type="number" value="${m.order}" style="width:70px"></td><td><input data-edit-member="emoji" data-id="${m.id}" value="${esc(m.emoji)}" style="width:70px"></td><td><input data-edit-member="name" data-id="${m.id}" value="${esc(m.name)}"></td><td><button class="btn small danger" data-del-member="${m.id}">削除</button></td></tr>`).join('')}</tbody></table>`)}
function questionsPage(){return shell(`<div class="topbar"><h2>お題管理</h2><button class="btn" data-go="home">戻る</button></div><table class="table"><thead><tr><th>使用</th><th>カテゴリー</th><th>お題</th><th></th></tr></thead><tbody>${data.questions.map(q=>`<tr><td><input type="checkbox" data-q-enabled="${q.id}" ${q.enabled?'checked':''}></td><td><input data-edit-q="category" data-id="${q.id}" value="${esc(q.category)}"></td><td><input data-edit-q="text" data-id="${q.id}" value="${esc(q.text)}" style="width:100%"></td><td><button class="btn small danger" data-del-q="${q.id}">削除</button></td></tr>`).join('')}</tbody></table><button class="btn primary" data-add-q>お題追加</button>`)}
function settingsPage(){const s=data.settings;return shell(`<div class="topbar"><h2>設定</h2><button class="btn" data-go="home">戻る</button></div>${memberAddForm()}<div class="form-grid">${[['oddsMemberPoint','メンバー一致の基礎点'],['oddsRankPoint','順位一致の基礎点'],['oddsTripleBonus','三連複ボーナス'],['oddsPerfectBonus','三連単ボーナス']].map(([key,label])=>`<label class="field">${label}<input data-setting="${key}" type="number" min="0" step="1" value="${s[key]??oddsDefaults[key]}"></label>`).join('')}<label class="field">オッズ上限<input data-setting="oddsCap" type="number" min="1" step="0.01" placeholder="上限なし" value="${s.oddsCap??''}"></label><label class="field">標準制限時間<input data-setting="time" type="number" value="${s.time}"></label></div><div class="grid" style="margin-top:20px">${[['absent','回答候補に欠席者を含める'],['repeatTarget','対象メンバーの重複を許可'],['repeatQuestion','お題の重複を許可'],['bgm','BGM'],['sfx','効果音'],['animations','アニメーション']].map(([k,l])=>`<label><input type="checkbox" data-setting="${k}" ${s[k]?'checked':''}> ${l}</label>`).join('')}</div>`)}
function helpPage(){return shell(`<div class="topbar"><h2>遊び方</h2><button class="btn" data-go="home">戻る</button></div><ol style="font-size:1.15rem;line-height:1.8"><li>参加者を選び、加入時期が偏らないチームを作ります。</li><li>抽選された対象者とお題に対して、本人が選ぶTOP3を各チームで予想します。</li><li>全チームの予想からオッズが決まります。メンバー一致と順位一致の配当に、三連複・三連単のボーナスを加算します。</li><li>司会者画面で回答を登録し、ゲーム画面だけをDiscordで共有してください。</li><li>正解は3位、2位、1位の順に発表。最終得点が一番高いチームが洞察王です。</li></ol><div class="notice">ゲーム状態はこのブラウザに自動保存されます。</div>`)}
function bind(){document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));document.querySelectorAll('[data-mid]').forEach(b=>b.onclick=()=>{if(page==='setup'){if(setupState.selected.has(b.dataset.mid))setupState.selected.delete(b.dataset.mid);else if(setupState.mode!=='solo'||setupState.selected.size<soloLimit)setupState.selected.add(b.dataset.mid);render()}else if(page==='host'&&['truth','predict'].includes(G().phase))chooseMember(b.dataset.mid)});document.querySelectorAll('[data-setup-back]').forEach(b=>b.onclick=()=>{setupState.step=Math.max(1,setupState.step-1);render()});$('#teamCount')?.addEventListener('change',e=>{setupState.teamCount=+e.target.value;render()});$('[data-make-teams]')?.addEventListener('click',()=>{const names=[...document.querySelectorAll('.teamname')].map(x=>x.value),colors=[...document.querySelectorAll('.teamcolor')].map(x=>x.value),parts=balanced([...setupState.selected],setupState.teamCount);setupState.teams=parts.map((members,i)=>({id:`t${Date.now()}-${i}`,name:names[i],color:colors[i],members}));setupState.step=3;render();toast('TEAM COMPLETE!')});$('[data-remake]')?.addEventListener('click',()=>{const p=balanced([...setupState.selected],setupState.teamCount);setupState.teams.forEach((t,i)=>t.members=p[i]);render()});$('[data-start-game]')?.addEventListener('click',newGame);$('[data-open-game]')?.addEventListener('click',()=>window.open('./?view=game','nexus-game','width=1280,height=760'));$('[data-full]')?.addEventListener('click',()=>document.documentElement.requestFullscreen?.());$('[data-draw-target]')?.addEventListener('click',drawRandom);$('[data-draw-question]')?.addEventListener('click',drawRandom);document.querySelectorAll('[data-next-phase]').forEach(b=>b.onclick=nextPhase);$('[data-reveal]')?.addEventListener('click',revealNext);$('[data-timer]')?.addEventListener('click',startTimer);$('[data-add-time]')?.addEventListener('click',()=>{G().timeLeft+=30;save();render()});$('#activeTeam')?.addEventListener('change',e=>{activeTeam=+e.target.value;render()});$('[data-reset-answer]')?.addEventListener('click',()=>{const game=G();if(inputLocked(game))return;currentAnswers(game).length=0;save();render()});$('[data-confirm-truth]')?.addEventListener('click',()=>{const game=G();if(game.truth.length!==3)return;game.truthConfirmed=!truthLocked(game);save();render()});$('[data-redo]')?.addEventListener('click',()=>{const g=G(),h=g.history.pop();if(h){h.results.forEach(r=>{const t=g.teams.find(x=>x.id===r.id);t.score-=r.points;t.stats.hits-=r.hits;t.stats.perfect-=r.perfect?1:0;t.stats.trifecta-=r.hits===3?1:0});}Object.assign(g,{phase:'predict',answerSession:crypto.randomUUID(),truth:[],truthConfirmed:false,odds:null,revealed:0,scored:false,timeLeft:data.settings.time,timerRunning:false});g.teams.forEach(t=>t.answers=[]);activeTeam=-1;save();render()});$('[data-new-reset]')?.addEventListener('click',()=>{if(confirm('現在のゲームを終了して新しく始めますか？')){data.game=null;save();go('setup')}});document.querySelectorAll('[data-del-member]').forEach(b=>b.onclick=()=>{data.members=data.members.filter(m=>m.id!==b.dataset.delMember);save();render()});document.querySelectorAll('[data-edit-member]').forEach(i=>i.onchange=()=>{M(i.dataset.id)[i.dataset.editMember]=i.dataset.editMember==='order'?+i.value:i.value;save()});$('[data-add-q]')?.addEventListener('click',()=>{data.questions.push({id:`q${crypto.randomUUID()}`,category:'新カテゴリー',text:'新しいお題',enabled:true});save();render()});document.querySelectorAll('[data-del-q]').forEach(b=>b.onclick=()=>{data.questions=data.questions.filter(q=>q.id!==b.dataset.delQ);save();render()});document.querySelectorAll('[data-edit-q]').forEach(i=>i.onchange=()=>{Q(i.dataset.id)[i.dataset.editQ]=i.value;save()});document.querySelectorAll('[data-q-enabled]').forEach(i=>i.onchange=()=>{Q(i.dataset.qEnabled).enabled=i.checked;save()});document.querySelectorAll('[data-setting]').forEach(i=>i.onchange=()=>{data.settings[i.dataset.setting]=i.type==='checkbox'?i.checked:i.dataset.setting==='oddsCap'&&i.value===''?null:+i.value;save()});if(page==='host'&&G()?.timerRunning)runTick()}
function moveTeamMember(id,from,to){if(from===to)return;setupState.teams[from].members=setupState.teams[from].members.filter(x=>x!==id);setupState.teams[to].members.push(id);render()}
const baseBind=bind;
bind=()=>{baseBind();if(page==='setup'&&setupState.step===3){document.querySelectorAll('[data-from]').forEach(b=>{b.onclick=()=>moveTeamMember(b.dataset.mid,+b.dataset.from,(+b.dataset.from+1)%setupState.teams.length);b.ondragstart=e=>e.dataTransfer.setData('text/plain',JSON.stringify({id:b.dataset.mid,from:+b.dataset.from}))});document.querySelectorAll('[data-team-index]').forEach(t=>{t.ondragover=e=>e.preventDefault();t.ondrop=e=>{e.preventDefault();try{const x=JSON.parse(e.dataTransfer.getData('text/plain'));moveTeamMember(x.id,x.from,+t.dataset.teamIndex)}catch{}}})}};
const rooms=setupRooms({
  game:G, candidates:candidateMembers, member:M, question:Q, save, render,
  notify:toast, isAnswerPhase, truthLocked, isHost:()=>page==='host', isApproval:()=>page==='approval'
});
if(page==='join')startParticipant($('#app'));
else render();
