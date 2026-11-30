(function(){
var $=function(i){return document.getElementById(i)};
var S={lists:[{id:'l1',name:'Playlist 1',q:[],cur:-1}],active:'l1'};
try{var s=JSON.parse(localStorage.getItem('occra_v1')||'null');if(s&&s.lists&&s.lists.length)S=s}catch(e){}
S.lists.forEach(function(l){l.name=l.name.replace(/^Danh sách /,'Playlist ');l.q.forEach(function(it){if(it.title&&it.title.indexOf('Đang tải')===0)it.title='Loading title…'})});
var shuffle=false,repeat=false,player=null,ready=false,dragFrom=-1,results=null,sessAdded=0;
function save(){try{localStorage.setItem('occra_v1',JSON.stringify(S))}catch(e){}}
function L(){return S.lists.filter(function(l){return l.id===S.active})[0]||S.lists[0]}
function fmt(t){t=Math.floor(t||0);return Math.floor(t/60)+':'+('0'+t%60).slice(-2)}
function msg(t){$('msg').textContent=t;if(t&&vmode)toast(t);if(t)setTimeout(function(){if($('msg').textContent===t)$('msg').textContent=''},4000)}
function fill(el,p){el.style.setProperty('--p',p+'%')}
function parseId(s){var m=s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/);if(m)return m[1];return /^[\w-]{11}$/.test(s)?s:null}
function api(path,params){
  if(API.indexOf('YOUR-WORKER')>-1){msg('Set API in config.js to your Worker URL first');return Promise.reject()}
  var qs=Object.keys(params).filter(function(k){return params[k]}).map(function(k){return k+'='+encodeURIComponent(params[k])}).join('&');
  return fetch(API+'/'+path+'?'+qs).then(function(r){return r.json()}).then(function(d){
    if(d.error){var em=(d.error.message||'').replace(/<[^>]+>/g,'');
      if(/playlist/i.test(em)&&/not be found|cannot be found/i.test(em))msg('This playlist is private or does not exist. For private playlists, use Import from YouTube.');
      else msg('API error: '+em.slice(0,80));
      throw 0}return d}).catch(function(e){if(e)msg('Cannot reach the server');throw 0});
}

/* ---- Google sign-in: the user's own YouTube playlists (token stays in memory, goes only to Google) ---- */
var gtoken=null,gclient=null;
function signIn(cb){
  if(GOOGLE_CLIENT_ID.indexOf('YOUR-CLIENT-ID')>-1){msg('Set GOOGLE_CLIENT_ID in config.js first');return}
  if(!window.google||!google.accounts){msg('Google sign-in is still loading, try again');return}
  if(gtoken){cb();return}
  gclient=gclient||google.accounts.oauth2.initTokenClient({client_id:GOOGLE_CLIENT_ID,scope:'https://www.googleapis.com/auth/youtube.readonly',
    callback:function(r){if(r.error){msg('Sign-in cancelled');return}gtoken=r.access_token;setTimeout(function(){gtoken=null},(r.expires_in-60)*1000);cb()}});
  gclient.requestAccessToken();
}
function gapi(path,params){
  var qs=Object.keys(params).filter(function(k){return params[k]}).map(function(k){return k+'='+encodeURIComponent(params[k])}).join('&');
  return fetch('https://www.googleapis.com/youtube/v3/'+path+'?'+qs,{headers:{Authorization:'Bearer '+gtoken}}).then(function(r){return r.json()}).then(function(d){
    if(d.error){if(d.error.code===401)gtoken=null;msg('YouTube error: '+(d.error.message||'').replace(/<[^>]+>/g,'').slice(0,160));throw 0}return d});
}
function showMine(){
  msg('Loading your playlists…');
  Promise.all([gapi('playlists',{part:'snippet,contentDetails',mine:'true',maxResults:50}),gapi('channels',{part:'contentDetails',mine:'true'}).catch(function(){return{items:[]}})]).then(function(a){
    var out=[],ch=a[1].items&&a[1].items[0],likes=ch&&ch.contentDetails.relatedPlaylists.likes;
    if(likes)out.push({pl:likes,title:'Liked videos',by:'Your likes'});
    (a[0].items||[]).forEach(function(p){out.push({pl:p.id,title:p.snippet.title,by:p.contentDetails.itemCount+' videos',thumb:(p.snippet.thumbnails&&p.snippet.thumbnails.default||{}).url})});
    out.hdr='Your YouTube playlists';results=out;msg(out.length?'Click a playlist to import it':'No playlists found');render();
  }).catch(function(){});
}
function importMine(it,tok,acc){
  acc=acc||[];msg('Importing "'+it.title.slice(0,30)+'"…');
  gapi('playlistItems',{part:'snippet',maxResults:50,playlistId:it.pl,pageToken:tok}).then(function(d){
    d.items.forEach(function(x){var sn=x.snippet;if(!sn.resourceId||/^(Private|Deleted) video$/.test(sn.title))return;
      acc.push({id:sn.resourceId.videoId,title:sn.title,by:(sn.videoOwnerChannelTitle||'').replace(' - Topic','')})});
    if(d.nextPageToken&&acc.length<300)importMine(it,d.nextPageToken,acc);
    else{
      var id='l'+Date.now();S.lists.push({id:id,name:it.title,q:[],cur:-1});S.active=id;results=null;if(ready)player.stopVideo();
      var r=addItems(acc);msg('Imported '+r.added+(r.added===1?' track':' tracks')+' into "'+it.title.slice(0,30)+'"');
    }
  }).catch(function(){});
}

/* ---- adding ---- */
function addItems(arr){
  var l=L(),first=l.q.length,have={},added=0,skipped=0;
  l.q.forEach(function(x){have[x.id]=1});
  arr.forEach(function(x){if(have[x.id]){skipped++;return}have[x.id]=1;l.q.push(x);added++});
  if(l.cur<0&&ready&&added)play(first);
  save();render();
  return{added:added,skipped:skipped};
}
function noembedTitle(it){
  function fail(){it.title='Untitled video';it.tmp=true;save();render()}
  fetch('https://noembed.com/json?url='+encodeURIComponent('https://www.youtube.com/watch?v='+it.id)).then(function(r){return r.json()})
    .then(function(d){if(d&&d.title){it.title=d.title;it.by=d.author_name||'';delete it.tmp;save();render()}else fail()}).catch(fail);
}
// Titles come from the Worker in one batched request (up to 50 ids); noembed is only the fallback.
function resolveTitles(items){
  items=items.filter(Boolean);if(!items.length)return;
  if(API.indexOf('YOUR-WORKER')>-1){items.forEach(noembedTitle);return}
  for(var i=0;i<items.length;i+=50)(function(chunk){
    fetch(API+'/videos?ids='+chunk.map(function(x){return x.id}).join(',')).then(function(r){return r.json()}).then(function(d){
      var map={},miss=[];(d.items||[]).forEach(function(x){map[x.id]=x});
      chunk.forEach(function(it){var m=map[it.id];if(m){it.title=m.title;it.by=m.by;delete it.tmp}else miss.push(it)});
      save();render();miss.forEach(noembedTitle);
    }).catch(function(){chunk.forEach(noembedTitle)});
  })(items.slice(i,i+50));
}
function addIds(ids){
  var have={};L().q.forEach(function(x){have[x.id]=1});
  var fresh=ids.filter(function(id,i){return !have[id]&&ids.indexOf(id)===i});
  var items=fresh.map(function(id){return{id:id,title:'Loading title…',by:'',tmp:true}});
  addItems(items);
  resolveTitles(items);
  return{added:fresh.length,skipped:ids.length-fresh.length};
}
function importPlaylist(pid,tok,acc){
  acc=acc||[];msg('Importing playlist…');
  api('playlist',{id:pid,pageToken:tok}).then(function(d){
    d.items.forEach(function(x){acc.push(x)});
    if(d.next&&acc.length<300)importPlaylist(pid,d.next,acc);
    else{var r=addItems(acc);msg('Added '+r.added+(r.added===1?' track':' tracks')+' from playlist'+(r.skipped?' ('+r.skipped+' already in this playlist)':''))}
  }).catch(function(){});
}
function search(qs){
  msg('Searching…');
  api('search',{q:qs}).then(function(d){results=d.items;sessAdded=0;msg('');render()}).catch(function(){});
}
var LINKRE=/(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/[^\s<>"']+/gi;
function extractLinks(text){
  var vids=[],pls=[],seen={};
  (String(text||'').match(LINKRE)||[]).forEach(function(u){
    var lm=u.match(/[?&]list=([\w-]+)/),id=parseId(u);
    if(id){if(!seen[id]){seen[id]=1;vids.push(id)}}                       // a video link wins, even inside a playlist
    else if(lm&&!/^(RD|LL|WL)/.test(lm[1])){if(!seen[lm[1]]){seen[lm[1]]=1;pls.push(lm[1])}}
  });
  return{vids:vids,pls:pls};
}
function reportAdd(r){
  if(r.added)toast('Added '+r.added+(r.added===1?' track':' tracks')+(r.skipped?' ('+r.skipped+' already in this playlist)':''));
  else toast(r.skipped===1?'Already in this playlist':'All '+r.skipped+' already in this playlist');
}
function ingest(text){
  var lk=extractLinks(text);
  if(!lk.vids.length&&!lk.pls.length){toast('No YouTube link found');return false}
  results=null;
  if(lk.vids.length)reportAdd(addIds(lk.vids));
  lk.pls.forEach(function(pid){importPlaylist(pid)});
  return true;
}
function submit(){
  hideSug();
  var v=$('url').value.trim();if(!v)return;
  var lk=extractLinks(v);
  if(lk.vids.length||lk.pls.length){ingest(v);$('url').value='';return}
  var toks=v.split(/[\s,]+/).filter(Boolean),ids=toks.map(parseId);
  if(ids.every(Boolean)){results=null;reportAdd(addIds(ids));$('url').value='';return}
  results=null;addRecent(v);search(v);
}
var toastT=null;
function toast(t){
  var e=$('toast');e.textContent=t;e.hidden=false;
  requestAnimationFrame(function(){e.classList.add('show')});
  clearTimeout(toastT);
  toastT=setTimeout(function(){e.classList.remove('show');setTimeout(function(){if(!e.classList.contains('show'))e.hidden=true},200)},2600);
}
function indexOfId(id){var q=L().q;for(var i=0;i<q.length;i++)if(q[i].id===id)return i;return-1}
function placeNext(tr,jump){
  var l=L(),i=indexOfId(tr.id),cur=l.q[l.cur],it;
  if(i>-1&&i===l.cur){toast('Already playing');return}
  if(l.cur<0)jump=true;
  if(i>-1){
    if(jump){play(i);toast('Playing now');return}
    it=l.q.splice(i,1)[0];
  }else{it={id:tr.id,title:tr.title,by:tr.by};sessAdded++}
  var ci=cur?l.q.indexOf(cur):-1,pos=ci<0?l.q.length:ci+1;
  l.q.splice(pos,0,it);
  l.cur=cur?l.q.indexOf(cur):-1;
  save();
  if(jump)play(pos);else render();
  toast(jump?'Playing now':'Playing next');
}

/* ---- render ---- */
function render(){
  var l=L();
  if(document.activeElement!==$('plname'))$('plname').value=l.name;
  renderDD();
  var ul=$('list'),keep=(results&&ul._src===results)?ul.scrollTop:0;ul.innerHTML='';ul._src=results;
  var src=results||l.q;
  $('hd').textContent=results?((results.hdr||'Search results')+(!results.hdr&&sessAdded?' · '+sessAdded+' added':'')):'Queue · '+l.q.length+(l.q.length===1?' track':' tracks');
  $('back').style.display=results?'inline':'none';$('back').textContent='← Queue ('+l.q.length+')';
  if(!src.length){
    var h=document.createElement('div');h.className='hint';
    if(results)h.textContent='No results';
    else{
      var hp=document.createElement('div');hp.className='hh';hp.textContent='This playlist is empty';h.appendChild(hp);
      [['Search or paste a link',function(){$('url').focus()}],['Import from YouTube',function(){$('mine').click()}],['How to use Occra',openHelp]].forEach(function(a){
        var b=document.createElement('button');b.className='hb';b.textContent=a[0];b.onclick=a[1];h.appendChild(b)});
    }
    ul.appendChild(h);
  }
  src.forEach(function(it,i){
    var li=document.createElement('li'),isCur=!results&&i===l.cur;if(isCur)li.className='cur';
    var im=document.createElement('img');var tsrc=it.pl?it.thumb:'https://i.ytimg.com/vi/'+it.id+'/default.jpg';if(tsrc)im.src=tsrc;im.alt='';
    var tx=document.createElement('span');tx.className='tx';
    var t=document.createElement('span');t.className='t';t.textContent=it.title;
    var by=document.createElement('span');by.className='by';by.textContent=it.by||'';
    tx.append(t,by);
    if(results){
      var dup=!it.pl&&indexOfId(it.id)>-1;
      var b=document.createElement('button');b.className='ib rb-add'+(dup?' ok':'');b.textContent=it.pl?'↓':(dup?'✓':'+');
      b.title=dup?'Already in this playlist':(it.pl?'Import this playlist':'Add to the end of the playlist');
      if(it.pl)li.append(im,tx,b);
      else{
        var ra=document.createElement('span');ra.className='racts';
        [['Play now',true],['Next',false]].forEach(function(a){
          var x=document.createElement('button');x.className='rb';x.textContent=a[0];x.title=a[1]?'Play now':'Play next';
          x.onclick=function(e){e.stopPropagation();placeNext({id:it.id,title:it.title,by:it.by},a[1])};ra.appendChild(x)});
        li.append(im,tx,ra,b);
      }
      li.onclick=function(){
        if(it.pl){importMine(it);return}
        if(indexOfId(it.id)>-1){toast('Already in this playlist');return}
        sessAdded++;addItems([{id:it.id,title:it.title,by:it.by}]);
      };
    }else{
      var g=document.createElement('span');g.className='grip';g.textContent='⠿';
      var n=document.createElement('span');n.className='n';n.textContent=isCur?'▶':i+1;
      var a=document.createElement('span');a.className='acts';
      [['▲',function(){move(i,i-1)}],['▼',function(){move(i,i+1)}],['✕',function(){del(i)}]].forEach(function(b){
        var x=document.createElement('button');x.textContent=b[0];x.onclick=function(e){e.stopPropagation();b[1]()};a.appendChild(x)});
      li.append(g,n,im,tx,a);li.draggable=true;
      li.onclick=function(){play(i)};
      li.ondragstart=function(e){dragFrom=i;li.classList.add('drag');e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',''+i)}catch(x){}};
      li.ondragend=function(){dragFrom=-1;render()};
      li.ondragover=function(e){e.preventDefault();li.classList.add('over')};
      li.ondragleave=function(){li.classList.remove('over')};
      li.ondrop=function(e){e.preventDefault();if(dragFrom>-1)move(dragFrom,i)};
    }
    ul.appendChild(li);
  });
  if(keep)ul.scrollTop=keep;
  var c=ul.querySelector('.cur');if(c)c.scrollIntoView({block:'nearest',behavior:'smooth'});
  var it=l.q[l.cur];
  $('title').textContent=it?it.title:'—';
  $('sub').textContent=it?(it.by||'YouTube'):'Nothing playing';
  $('empty').style.display=it?'none':'grid';
}
function move(a,b){var l=L();if(b<0||b>=l.q.length||a===b)return;var ci=l.q[l.cur],x=l.q.splice(a,1)[0];l.q.splice(b,0,x);l.cur=ci?l.q.indexOf(ci):-1;save();render()}
function del(i){
  var l=L(),was=i===l.cur;l.q.splice(i,1);
  if(was){l.cur=-1;if(l.q.length)play(Math.min(i,l.q.length-1));else if(ready)player.stopVideo()}
  else if(i<l.cur)l.cur--;
  save();render();
}

/* ---- player ---- */
window.onYouTubeIframeAPIReady=function(){
  player=new YT.Player('yt',{width:'100%',height:'100%',playerVars:{playsinline:1,rel:0,modestbranding:1,controls:0,disablekb:1,cc_load_policy:0,iv_load_policy:3},
    events:{onReady:function(){ready=true;player.setVolume($('vol').value);var l=L();if(l.cur>=0&&l.q[l.cur])player.cueVideoById(l.q[l.cur].id);render()},
      onStateChange:onState,onError:function(){msg('This video can\'t be played, skipped');next(true)}}});
};
var tag=document.createElement('script');tag.src='https://www.youtube.com/iframe_api';document.head.appendChild(tag);
function play(i){var l=L();if(i<0||i>=l.q.length)return;l.cur=i;save();render();if(ready)player.loadVideoById(l.q[i].id)}
var msSet=false;
function mediaSession(it){
  if(!('mediaSession' in navigator))return;
  navigator.mediaSession.metadata=new MediaMetadata({title:it.title,artist:it.by||'YouTube',album:'Occra',artwork:[{src:'https://i.ytimg.com/vi/'+it.id+'/hqdefault.jpg',sizes:'480x360',type:'image/jpeg'}]});
  if(msSet)return;msSet=true;
  [['play',function(){player.playVideo()}],['pause',function(){player.pauseVideo()}],['nexttrack',next],['previoustrack',prev]].forEach(function(h){try{navigator.mediaSession.setActionHandler(h[0],h[1])}catch(e){}});
}
function next(){
  var l=L(),n;if(!l.q.length)return;
  if(shuffle&&l.q.length>1){do{n=Math.floor(Math.random()*l.q.length)}while(n===l.cur)}
  else{n=l.cur+1;if(n>=l.q.length){if(repeat)n=0;else return}}
  play(n);
}
function prev(){var l=L();if(player&&player.getCurrentTime()>3){player.seekTo(0);return}play(l.cur>0?l.cur-1:(repeat?l.q.length-1:0))}
function onState(e){
  var l=L(),it=l.q[l.cur];
  $('pp').textContent=e.data===1?'⏸':'▶';
  if(e.data===1&&it)mediaSession(it);
  if(e.data===1){try{player.unloadModule('captions');player.unloadModule('cc')}catch(x){}}
  if(e.data===1&&it){var d=player.getVideoData();
    if(d.title&&(it.tmp||!it.by)){it.title=d.title;it.by=d.author||it.by;delete it.tmp;save();render()}}
  if(e.data===0){if(repeat&&l.q.length===1){player.seekTo(0);player.playVideo()}else next()}
}
setInterval(function(){
  if(!ready||!player.getDuration)return;
  var d=player.getDuration(),c=player.getCurrentTime(),sk=$('seek');
  if(d&&!sk.dataset.drag){sk.value=c/d*1000;fill(sk,c/d*100)}
  $('cur').textContent=fmt(c);$('dur').textContent=fmt(d);
},500);

/* ---- styled dialog (replaces the browser's prompt/confirm) ---- */
function dialog(o){
  return new Promise(function(res){
    var m=$('modal'),inp=$('mInput'),ok=$('mOk'),cancel=$('mCancel');
    $('mTitle').textContent=o.title;$('mText').textContent=o.text||'';$('mText').style.display=o.text?'':'none';
    inp.style.display=o.input?'':'none';inp.value=o.value||'';inp.placeholder=o.placeholder||'';
    ok.textContent=o.ok||'OK';ok.className='mo'+(o.danger?' danger':'');
    m.hidden=false;if(o.input){inp.focus();inp.select()}else ok.focus();
    function done(v){m.hidden=true;m.onkeydown=m.onclick=ok.onclick=cancel.onclick=null;res(v)}
    function accept(){if(o.input){var v=inp.value.trim();if(!v){inp.focus();return}done(v)}else done(true)}
    ok.onclick=accept;
    cancel.onclick=function(){done(o.input?null:false)};
    m.onclick=function(e){if(e.target===m)cancel.onclick()};
    m.onkeydown=function(e){if(e.key==='Escape'){e.preventDefault();cancel.onclick()}else if(e.key==='Enter'&&e.target.tagName!=='BUTTON'){e.preventDefault();accept()}};
  });
}

/* ---- playlist dropdown (custom, styled) ---- */
function renderDD(){
  var l=L(),m=$('ddm');$('ddt').textContent=l.name;m.innerHTML='';
  S.lists.forEach(function(x){
    var it=document.createElement('div');it.className='ddi'+(x.id===l.id?' on':'');it.setAttribute('role','option');it.tabIndex=-1;
    var d=document.createElement('i'),n=document.createElement('span'),c=document.createElement('span');
    n.className='ddn';n.textContent=x.name;c.className='ddc';c.textContent=x.q.length;
    it.append(d,n,c);it.onclick=function(){pick(x.id)};m.appendChild(it);
  });
}
function openDD(){$('ddm').hidden=false;$('ddb').setAttribute('aria-expanded','true');$('ddb').classList.add('open');var on=$('ddm').querySelector('.on');if(on)on.scrollIntoView({block:'nearest'})}
function closeDD(){$('ddm').hidden=true;$('ddb').setAttribute('aria-expanded','false');$('ddb').classList.remove('open')}
function pick(id){
  closeDD();if(id===S.active)return;
  S.active=id;results=null;var l=L();save();render();
  if(ready){if(l.cur>=0&&l.q[l.cur])player.cueVideoById(l.q[l.cur].id);else player.stopVideo()}
}

/* ---- help guide ---- */
var HELP=[
{t:'Search and add',x:'Type in the box on the right and suggestions appear as you type. Pick one, or press Enter, to see results, then click a song to add it. Hover over a result to Play now or play it Next.',i:`<svg viewBox="0 0 400 190"><rect class="a" x="30" y="10" width="270" height="32" rx="10" style="stroke:var(--o)"/><text class="t" x="44" y="30" style="font-size:12px">lofi</text><rect class="o" x="68" y="21" width="1.5" height="13"/><rect class="o" x="310" y="10" width="60" height="32" rx="10"/><text class="d" x="340" y="30" text-anchor="middle">Add</text>
<rect class="a" x="30" y="48" width="270" height="78" rx="10"/>
<circle class="sm" cx="46" cy="65" r="3.5" style="stroke-width:1.5"/><path class="sm" d="M49 68l3 3" style="stroke-width:1.5"/><text class="t" x="62" y="69" style="font-size:11.5px">Search for “lofi”</text>
<rect class="l" x="36" y="77" width="258" height="22" rx="6" style="opacity:.55"/><circle class="sm" cx="46" cy="88" r="3.5" style="stroke-width:1.5"/><path class="sm" d="M49 91l3 3" style="stroke-width:1.5"/><text x="62" y="92" style="font-size:11.5px;fill:var(--mu)">lofi <tspan style="fill:var(--w);font-weight:700">hip hop</tspan></text>
<circle class="sm" cx="46" cy="110" r="3.5" style="stroke-width:1.5"/><path class="sm" d="M49 113l3 3" style="stroke-width:1.5"/><text x="62" y="114" style="font-size:11.5px;fill:var(--mu)">lofi <tspan style="fill:var(--w);font-weight:700">girl</tspan></text>
<rect class="a" x="30" y="136" width="340" height="44" rx="10"/><rect class="l" x="42" y="144" width="36" height="28" rx="5"/><text class="t" x="90" y="156" style="font-size:12px;font-weight:700">Result title</text><text class="s" x="90" y="169">Artist</text>
<rect class="l" x="200" y="148" width="58" height="20" rx="6"/><text x="229" y="162" text-anchor="middle" style="font-size:9.5px;font-weight:700;fill:var(--w)">Play now</text><rect class="l" x="262" y="148" width="40" height="20" rx="6"/><text x="282" y="162" text-anchor="middle" style="font-size:9.5px;font-weight:700;fill:var(--w)">Next</text>
<rect class="so" x="332" y="147" width="26" height="22" rx="7" style="fill:var(--o-soft)"/><text x="345" y="162" text-anchor="middle" style="fill:var(--o);font-size:12px">✓</text></svg>`},
{t:'Paste or drag a link',x:'Copy a YouTube link and press Ctrl+V anywhere on the page, or drag a link into the window. The video is added to your current playlist, and several links at once are fine.',i:`<svg viewBox="0 0 400 190"><rect class="sd" x="20" y="14" width="360" height="162" rx="18"/>
<rect class="a" x="106" y="30" width="188" height="24" rx="12"/><text x="200" y="46" text-anchor="middle" style="font-size:10px">youtu.be/dQw4w9WgXcQ</text>
<path class="so" d="M200 60v14m-5-5l5 5 5-5"/>
<text class="t" x="200" y="100" text-anchor="middle" style="font-size:13px;font-weight:700">Drop a YouTube link to add it</text>
<text class="s" x="200" y="118" text-anchor="middle">or paste it anywhere on the page</text>
<rect class="a" x="160" y="130" width="38" height="24" rx="7"/><text class="t" x="179" y="146" text-anchor="middle" style="font-size:10.5px">Ctrl</text><text x="208" y="146" text-anchor="middle" style="font-size:12px">+</text><rect class="a" x="218" y="130" width="26" height="24" rx="7"/><text class="t" x="231" y="146" text-anchor="middle" style="font-size:11px;font-weight:700">V</text></svg>`},
{t:'Import a public playlist',x:'Paste or drag a YouTube playlist link (the page whose address contains /playlist?list=) and Occra imports up to 300 tracks into your current playlist. This works for public and unlisted playlists.',i:`<svg viewBox="0 0 400 190"><rect class="a" x="30" y="22" width="270" height="34" rx="10"/><text x="44" y="43" style="font-size:10.5px">youtube.com/playlist?list=PLxxxxxxxx</text><rect class="o" x="310" y="22" width="60" height="34" rx="10"/><text class="d" x="340" y="43" text-anchor="middle">Add</text>
<path class="so" d="M200 62v14m-5-5l5 5 5-5"/>
<rect class="a" x="30" y="86" width="340" height="14" rx="6"/><rect class="a" x="30" y="106" width="340" height="14" rx="6" style="opacity:.8"/><rect class="a" x="30" y="126" width="340" height="14" rx="6" style="opacity:.6"/><rect class="a" x="30" y="146" width="340" height="14" rx="6" style="opacity:.4"/>
<text class="s" x="370" y="176" text-anchor="end">public &amp; unlisted · up to 300 tracks</text></svg>`},
{t:'Import private playlists & Liked videos',x:'Click Import from YouTube at the top right and sign in with Google. Your playlists show up in the list, so click one to bring it into a new Occra playlist.',i:`<svg viewBox="0 0 400 190"><text x="30" y="40" style="font-size:11px">Sign in with Google</text><text class="s" x="30" y="55">then pick a playlist →</text><rect class="o" x="210" y="22" width="160" height="34" rx="10"/><text class="d" x="290" y="43" text-anchor="middle">Import from YouTube</text>
<rect class="a" x="30" y="74" width="340" height="30" rx="9"/><text class="t" x="44" y="93" style="font-size:12px;font-weight:700">Liked videos</text><rect class="l" x="334" y="80" width="24" height="18" rx="6"/><text x="346" y="93" text-anchor="middle" style="fill:var(--w)">↓</text>
<rect class="a" x="30" y="110" width="340" height="30" rx="9"/><text x="44" y="129" style="font-size:12px">Road trip · 42 videos</text><rect class="so" x="334" y="116" width="24" height="18" rx="6"/><text x="346" y="129" text-anchor="middle" style="fill:var(--o)">↓</text>
<rect class="a" x="30" y="146" width="340" height="30" rx="9" style="opacity:.7"/><text x="44" y="165" style="font-size:12px">Study mix · 120 videos</text><rect class="l" x="334" y="152" width="24" height="18" rx="6"/><text x="346" y="165" text-anchor="middle" style="fill:var(--w)">↓</text></svg>`,note:true},
{t:'Organize your playlists',x:'Drag tracks to reorder them, or use the ▲ ▼ buttons. Click the playlist name to rename it, and use the menu to switch between playlists or create new ones.',i:`<svg viewBox="0 0 400 190"><rect class="a" x="30" y="16" width="200" height="30" rx="9"/><text x="44" y="35" style="fill:var(--w);font-size:12px">Playlist 1</text><text x="214" y="35" style="font-size:12px">▾</text><rect class="a" x="240" y="16" width="30" height="30" rx="9"/><text x="255" y="36" text-anchor="middle" style="font-size:14px">+</text>
<rect class="a" x="30" y="62" width="340" height="32" rx="9"/><path class="dots" d="M42 70v16m6-16v16"/><text x="64" y="82" style="font-size:12px">Track one</text>
<rect class="a" x="38" y="98" width="340" height="32" rx="9" style="fill:var(--bg)"/><rect x="38" y="98" width="340" height="32" rx="9" class="sd"/><path class="dots" d="M50 106v16m6-16v16"/><text class="t" x="72" y="118" style="font-size:12px">Track two (dragging)</text>
<rect class="a" x="30" y="134" width="340" height="32" rx="9"/><path class="dots" d="M42 142v16m6-16v16"/><text x="64" y="154" style="font-size:12px">Track three</text><text x="310" y="154" style="font-size:11px">▲</text><text x="328" y="154" style="font-size:11px">▼</text><text x="346" y="154" style="font-size:11px">✕</text></svg>`},
{t:'Video mode & shortcuts',x:'Video mode hides the playlist and gives the video the whole screen. Press V to toggle it, Space to play or pause, Esc to leave video mode, and ? to open this guide. Pasting and dragging links still works there.',i:`<svg viewBox="0 0 400 190"><rect class="a" x="22" y="24" width="248" height="140" rx="9"/><path class="m" d="M132 78l32 16-32 16z"/><rect class="l" x="22" y="172" width="248" height="3" rx="1.5"/><rect class="o" x="22" y="172" width="90" height="3" rx="1.5"/>
<path class="l" d="M284 24v152" stroke="var(--ln)" stroke-width="1"/><circle class="o" cx="338" cy="70" r="17"/><path d="M333 62l12 8-12 8z" style="fill:var(--bg)"/><circle class="a" cx="300" cy="70" r="9"/><circle class="a" cx="376" cy="70" r="9"/><rect class="l" x="298" y="102" width="82" height="3" rx="1.5"/><rect class="w" x="298" y="102" width="56" height="3" rx="1.5"/>
<rect class="a" x="298" y="126" width="22" height="22" rx="6"/><text class="t" x="309" y="141" text-anchor="middle" style="font-weight:700">V</text><rect class="a" x="326" y="126" width="38" height="22" rx="6"/><text class="t" x="345" y="141" text-anchor="middle" style="font-size:10px">Space</text><rect class="a" x="298" y="154" width="30" height="22" rx="6"/><text class="t" x="313" y="169" text-anchor="middle" style="font-size:10px">Esc</text></svg>`}
],hi=0;
function renderHelp(){
  var p=HELP[hi],last=hi===HELP.length-1;
  $('hIll').innerHTML=p.i;$('hTitle').textContent=p.t;$('hText').textContent=p.x;
  var n=$('hNote');n.innerHTML='';
  if(p.note){
    n.appendChild(document.createTextNode("Can't sign in? Contact the developer"));
    var ct=(typeof CONTACT!=='undefined'&&CONTACT&&CONTACT.indexOf('YOUR-EMAIL')<0)?CONTACT:'';
    if(ct){n.appendChild(document.createTextNode(': '));var a=document.createElement('a');a.href=ct.indexOf('@')>-1&&ct.indexOf('://')<0?'mailto:'+ct:ct;a.textContent=ct;a.target='_blank';a.rel='noopener';n.appendChild(a)}
    else n.appendChild(document.createTextNode('.'));
  }
  var d=$('hDots');d.innerHTML='';HELP.forEach(function(x,i){var e=document.createElement('i');if(i===hi)e.className='on';d.appendChild(e)});
  $('hPrev').disabled=hi===0;$('hNext').disabled=last;$('hDone').hidden=!last;
}
function openHelp(){hi=0;renderHelp();$('help').hidden=false;$('hNext').focus()}
function closeHelp(){$('help').hidden=true;try{localStorage.setItem('occra_help','1')}catch(e){}}
function helpGo(d){var n=hi+d;if(n<0||n>=HELP.length)return;hi=n;renderHelp()}

/* ---- search suggestions: local recents + Google autocomplete via the Worker ---- */
var sug={items:[],act:-1,tok:0,cache:{},timer:null,head:false};
var IC_S='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
var IC_R='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
function getRecent(){try{var r=JSON.parse(localStorage.getItem('occra_recent')||'[]');return Array.isArray(r)?r:[]}catch(e){return[]}}
function setRecent(r){try{localStorage.setItem('occra_recent',JSON.stringify(r.slice(0,10)))}catch(e){}}
function addRecent(q){q=q.trim();if(!q)return;var r=getRecent().filter(function(x){return x.toLowerCase()!==q.toLowerCase()});r.unshift(q);setRecent(r)}
function delRecent(q){setRecent(getRecent().filter(function(x){return x!==q}))}
function looksLikeLink(v){return /^https?:\/\//i.test(v)||/(youtu\.be|youtube\.com)/i.test(v)||!!parseId(v)}
function buildSug(v,remote){
  var items=[],low=v.toLowerCase(),seen={};
  if(v){items.push({k:'q',t:v});seen[low]=1}
  getRecent().filter(function(x){return !v||x.toLowerCase().indexOf(low)>-1}).slice(0,v?4:6).forEach(function(x){var k=x.toLowerCase();if(!seen[k]){seen[k]=1;items.push({k:'r',t:x})}});
  (remote||[]).slice(0,6).forEach(function(x){var k=x.toLowerCase();if(!seen[k]){seen[k]=1;items.push({k:'s',t:x})}});
  return items;
}
function hideSug(){$('sug').hidden=true;sug.act=-1}
function markSug(){[].forEach.call($('sug').querySelectorAll('.sg'),function(e,i){e.classList.toggle('on',i===sug.act)})}
function renderSug(){
  var box=$('sug'),v=$('url').value.trim();box.innerHTML='';
  if(!sug.items.length){box.hidden=true;return}
  if(sug.head){var hd=document.createElement('div');hd.className='sgh';hd.textContent='Recent searches';box.appendChild(hd)}
  sug.items.forEach(function(it,i){
    var row=document.createElement('div');row.className='sg '+it.k+(i===sug.act?' on':'');row.setAttribute('role','option');
    var ic=document.createElement('span');ic.className='sgi';ic.innerHTML=it.k==='r'?IC_R:IC_S;
    var tx=document.createElement('span');tx.className='sgt';
    if(it.k==='q'){tx.appendChild(document.createTextNode('Search for '));var b=document.createElement('b');b.textContent='\u201c'+it.t+'\u201d';tx.appendChild(b)}
    else if(v&&it.t.toLowerCase().indexOf(v.toLowerCase())===0){tx.appendChild(document.createTextNode(it.t.slice(0,v.length)));var b2=document.createElement('b');b2.textContent=it.t.slice(v.length);tx.appendChild(b2)}
    else tx.textContent=it.t;
    row.append(ic,tx);
    if(it.k==='r'){var x=document.createElement('button');x.className='sgx';x.title='Remove';x.textContent='\u2715';
      x.onmousedown=function(e){e.preventDefault();e.stopPropagation();delRecent(it.t);onType()};row.appendChild(x)}
    row.onmousedown=function(e){e.preventDefault();pickSug(i)};
    row.onmouseenter=function(){sug.act=i;markSug()};
    box.appendChild(row);
  });
  box.hidden=false;
}
function pickSug(i){
  var it=sug.items[i];if(!it)return;
  $('url').value=it.t;hideSug();results=null;addRecent(it.t);search(it.t);
}
function fetchSug(v,key,tok){
  if(API.indexOf('YOUR-WORKER')>-1)return;
  fetch(API+'/suggest?q='+encodeURIComponent(v)).then(function(r){return r.json()}).then(function(d){
    if(!d||!d.items)return;sug.cache[key]=d.items;
    if(tok!==sug.tok||document.activeElement!==$('url')||$('url').value.trim().toLowerCase()!==key)return;
    var keep=sug.act;sug.items=buildSug(v,d.items);sug.act=keep<sug.items.length?keep:-1;renderSug();
  }).catch(function(){});
}
function onType(){
  var v=$('url').value.trim(),key=v.toLowerCase();clearTimeout(sug.timer);sug.act=-1;
  if(v&&looksLikeLink(v)){hideSug();return}
  sug.head=!v;sug.items=buildSug(v,v.length>=2?sug.cache[key]:null);renderSug();
  if(v.length<2||sug.cache[key])return;
  var tok=++sug.tok;sug.timer=setTimeout(function(){fetchSug(v,key,tok)},220);
}

/* ---- UI ---- */
var vmode=false;
try{vmode=localStorage.getItem('occra_vmode')==='1'}catch(e){}
var wantV=vmode;   // the mode the user asked for (vmode itself only changes once a transition's update callback runs)
var vtBusy=null;
function setMode(v,anim){
  wantV=v;
  function apply(){
    vmode=v;document.body.classList.toggle('vmode',v);
    $('vm').querySelector('span').textContent=v?'Show playlist':'Video mode';
    try{localStorage.setItem('occra_vmode',v?'1':'0')}catch(e){}
  }
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!anim||reduce||!document.startViewTransition){apply();return}
  if(vtBusy){try{vtBusy.skipTransition()}catch(e){}}
  var root=document.documentElement,t;
  root.classList.add('vt');
  t=vtBusy=document.startViewTransition(apply);
  t.ready.catch(function(){});t.updateCallbackDone.catch(function(){});
  function done(){if(vtBusy===t){vtBusy=null;root.classList.remove('vt')}}
  t.finished.then(done,done);
}

$('go').onclick=submit;
$('vm').onclick=function(){setMode(!wantV,true)};
$('hb').onclick=openHelp;$('hClose').onclick=closeHelp;$('hDone').onclick=closeHelp;
$('hPrev').onclick=function(){helpGo(-1)};$('hNext').onclick=function(){helpGo(1)};
$('help').onclick=function(e){if(e.target===$('help'))closeHelp()};
/* paste a link anywhere / drop a link onto the window */
function clipText(e){var d=e.clipboardData||window.clipboardData;return d?d.getData('text'):''}
$('url').addEventListener('paste',function(e){
  var t=clipText(e),lk=extractLinks(t);
  if((lk.vids.length||lk.pls.length)&&!t.replace(LINKRE,'').replace(/[\s,]+/g,'').length){e.preventDefault();hideSug();ingest(t);$('url').value=''}
});
document.addEventListener('paste',function(e){
  var tg=e.target;
  if(tg&&(tg.tagName==='INPUT'||tg.tagName==='TEXTAREA'||tg.isContentEditable))return;
  if(!$('help').hidden||!$('modal').hidden)return;
  var t=clipText(e);if(!t)return;
  e.preventDefault();ingest(t);
});
var dropDepth=0;
function extDrag(e){var ty=e.dataTransfer&&e.dataTransfer.types;return dragFrom<0&&!!ty&&[].some.call(ty,function(x){return x==='text/uri-list'||x==='text/plain'||x==='text/x-moz-url'})}
document.addEventListener('dragenter',function(e){if(!extDrag(e))return;dropDepth++;$('dropzone').hidden=false});
document.addEventListener('dragover',function(e){if(!extDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy'});
document.addEventListener('dragleave',function(e){if(!extDrag(e))return;dropDepth=Math.max(0,dropDepth-1);if(!dropDepth||!e.relatedTarget){dropDepth=0;$('dropzone').hidden=true}});
document.addEventListener('drop',function(e){
  if(!extDrag(e))return;
  e.preventDefault();dropDepth=0;$('dropzone').hidden=true;
  var dt=e.dataTransfer;ingest(dt.getData('text/uri-list')||dt.getData('text/x-moz-url')||dt.getData('text/plain'));
});
$('mine').onclick=function(){signIn(showMine)};
$('url').oninput=onType;
$('url').onfocus=onType;
$('url').onblur=function(){hideSug()};
$('url').onkeydown=function(e){
  var open=!$('sug').hidden,n=sug.items.length;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    if(!n)return;e.preventDefault();if(!open)renderSug();
    sug.act=e.key==='ArrowDown'?(sug.act+1)%n:(sug.act<=0?n-1:sug.act-1);markSug();
  }else if(e.key==='Enter'){
    if(open&&sug.act>-1){e.preventDefault();pickSug(sug.act)}else submit();
  }else if(e.key==='Escape'){hideSug()}
};
$('back').onclick=function(){results=null;render()};
$('pp').onclick=function(){if(!ready)return;var l=L();if(l.cur<0&&l.q.length){play(0);return}player.getPlayerState()===1?player.pauseVideo():player.playVideo()};
$('next').onclick=next;$('prev').onclick=prev;
$('shuf').onclick=function(){shuffle=!shuffle;this.classList.toggle('on',shuffle)};
$('rep').onclick=function(){repeat=!repeat;this.classList.toggle('on',repeat)};
var vol=$('vol');fill(vol,80);
vol.oninput=function(){fill(vol,this.value);ready&&player.setVolume(this.value)};
var sk=$('seek');
sk.onmousedown=sk.ontouchstart=function(){this.dataset.drag=1};
sk.oninput=function(){fill(sk,this.value/10)};
sk.onchange=function(){delete this.dataset.drag;if(ready)player.seekTo(player.getDuration()*this.value/1000,true)};
$('ddb').onclick=function(){$('ddm').hidden?openDD():closeDD()};
document.addEventListener('click',function(e){if(!$('dd').contains(e.target))closeDD()});
$('dd').onkeydown=function(e){
  var items=[].slice.call($('ddm').children);
  if(e.key==='Escape'){closeDD();$('ddb').focus()}
  else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();if($('ddm').hidden)openDD();
    var i=items.indexOf(document.activeElement);
    i=e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i<0?items.length-1:i-1);
    if(items[i])items[i].focus();
  }else if(e.key==='Enter'&&document.activeElement.classList.contains('ddi')){e.preventDefault();document.activeElement.click()}
};
$('nl').onclick=function(){
  dialog({title:'New playlist',input:true,placeholder:'Playlist name',ok:'Create'}).then(function(n){
    if(!n)return;var id='l'+Date.now();S.lists.push({id:id,name:n,q:[],cur:-1});S.active=id;results=null;save();render();if(ready)player.stopVideo();
  });
};
$('rn').onclick=function(){var e=$('plname');e.focus();e.select()};
$('plname').onkeydown=function(e){if(e.key==='Enter')this.blur();if(e.key==='Escape'){this.value=L().name;this.blur()}};
$('plname').onblur=function(){var n=this.value.trim();if(n)L().name=n;this.value=L().name;save();render()};
$('dl').onclick=function(){
  if(S.lists.length<2){msg('You need at least one playlist');return}
  var cur=L(),n=cur.q.length;
  dialog({title:'Delete playlist?',text:'"'+cur.name+'"'+(n?' and its '+n+(n===1?' track':' tracks'):'')+' will be removed from this browser.',ok:'Delete',danger:true}).then(function(yes){
    if(!yes)return;
    S.lists=S.lists.filter(function(x){return x.id!==cur.id});S.active=S.lists[0].id;results=null;save();render();
    var l=L();if(ready){if(l.cur>=0&&l.q[l.cur])player.cueVideoById(l.q[l.cur].id);else player.stopVideo()}
  });
};
document.addEventListener('keydown',function(e){
  if(!$('help').hidden){if(e.key==='ArrowRight'){e.preventDefault();helpGo(1)}else if(e.key==='ArrowLeft'){e.preventDefault();helpGo(-1)}else if(e.key==='Escape'){e.preventDefault();closeHelp()}return}
  if(!$('modal').hidden||e.target.tagName==='INPUT'||e.target.closest('#dd'))return;if(e.code==='Space'){e.preventDefault();$('pp').click()}
  else if(e.key==='v'||e.key==='V'){setMode(!wantV,true)}
  else if(e.key==='Escape'&&wantV){setMode(false,true)}
  else if(e.key==='?'){openHelp()}});
setMode(vmode);
(function(){var old=[];S.lists.forEach(function(l){l.q.forEach(function(it){var t=it.title||'';if(it.tmp||/^Video [\w-]{11}$/.test(t)||t.indexOf('Loading')===0){it.tmp=true;old.push(it)}})});resolveTitles(old)})();
render();
try{if(!localStorage.getItem('occra_help'))setTimeout(openHelp,700)}catch(e){}
})();