const el=id=>document.getElementById(id), tabs=['总览','玩家明细','对局与反馈','按钮路径','卡牌与技能','留存','首关体验'];
const word={'pvp-bot-start':'教官开战','pvp-bot-win':'陪练胜','pvp-bot-loss':'陪练负','pvp-bot-draw':'陪练平','pvp-bot-preempt':'陪练转真人','pvp-bot-rematch':'换教官',pvp:'真人联机','pvp-open':'联机大厅','pvp-bg':'后台排位','pvp-queue-next':'结算挂旗','pvp-warmup':'镜像热身','pvp-room':'好友房','pvp-match':'快速匹配','pvp-replay':'观看回放','pvp-rtt':'开场延迟','talent-win':'首胜解锁天赋教学','talent-learned':'首个统帅天赋已生效','talent-shown':'强化就绪卡展示','talent-joined':'强化后进入第 2 关',direct:'天赋直达',other:'其他入口',rapid:'疾速战役',pace:'切换战役节奏',cycle:'补充低费先锋','cycle-undo':'撤销调牌',no_elixir:'预选时费用不足',bad_zone:'落点不可部署',hand_only:'选牌后未落点',breach:'攻破守卫塔',checkpoint:'离场时比分',opening:'首关版本',reward:'已领取奖励',double:'双倍奖励',host:'宿主激励',pagehide:'离页',back:'返回',hall:'择主大殿',button:'点击',enter:'进入',exit:'退出',start:'开战',finish:'结算',leave:'离开对局',time:'活跃',hide:'切到后台',resume:'回到前台',vote:'体验评价',ally:'我方',enemy:'电脑',demo:'演示',deploy:'部署',skill:'战技',summon:'召唤',revive:'复生',detonate:'亡语自爆',charge:'冲锋命中',dash:'突进',item:'道具',arrow:'穿云箭',left:'左路冲锋',right:'右路冲锋',spring:'灵泉',frost:'霜环',rider:'战鼓',campaign:'远征',practice:'常规练习',sigils:'双桥夺印',banners:'冲锋旗',arena:'天梯',boss:'首领',bounty:'每日悬赏',chess:'战棋',win:'胜利',loss:'失败',surrender:'认输',draw:'平局',close:'势均力敌',fun:'过瘾',stuck:'太僵持',easy:'太简单',hard:'太难',lag:'不流畅',alliance:'联盟',horde:'部落',deck:'卡组',talents:'天赋',honorShop:'荣誉商店',records:'战绩',battle:'主城',field:'战场',details:'详情',showcase:'演示',result:'结算',study:'演武场','intro-red':'领红卡','intro-deck':'一键配牌','intro-ready':'准备开战'};
const labels={'learn-first':'一键点亮首个天赋','talent-stage2':'天赋页直达第 2 关','talent-study':'继续研究天赋','try-rapid':'结算尝试疾速','guide-sortie':'领卡配牌并出征','preview-sortie':'演示直达首战','choose-faction':'选择阵营','guide-red':'领取补给','guide-deck':'一键配牌','guide-fight':'开战','guide-talents':'天赋引导','skip-guide':'跳过','open-guide':'继续引导','guide-pair':'看搭档','pair-back':'返回原牌','lesson-later':'暂缓天赋',detail:'查看卡牌','card-demo':'技能演示',showcase:'红卡演示',study:'逐帧动作','art-open':'查看原画','art-page':'切换原画',launch:'开战',card:'选择手牌',switch:'切换阵营','open-hall':'择主大殿',tab:'底栏',home:'回主城',again:'下一局',exit:'认输',close:'关闭',autoDeck:'一键组牌',map:'地图',track:'播放曲目',mute:'声音',equip:'上阵',swap:'换牌',upgrade:'升级',learn:'学天赋',double:'双倍奖励',role:'兵种',rarity:'品质',banner:'冲锋旗',square:'战棋格',promote:'升变',preview:'预览地图',tree:'天赋树',training:'特训',shards:'碎片',gift:'领取',redeem:'兑换',matrix:'克制表','banners-only':'冲锋旗试炼',classic:'常规练习','demo-replay':'重播','demo-pause':'暂停或继续','demo-speed':'变速','damage-table':'伤害统计',drops:'碎片明细'};
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';');
let catalog={},data,tab=({'#opening':6,'#retention':5,'#samples':4})[location.hash]??0,person='',offset=0,seq=0,tables=[],details;
const name=k=>Object.hasOwn(word,k)?word[k]:catalog.maps?.[k]||k||'—';
const who=k=>catalog.cards?.[k]?.name||name(k);
const click=k=>labels[k]||name(k);
const duration=s=>s===null?'—':Math.floor(Math.round(s)/60)+'分'+Math.round(s)%60+'秒';
const stamp=t=>new Date(t+28800000).toISOString().slice(5,19).replace('T',' ');
const sum=(rows,key)=>rows.reduce((a,r)=>a+r[key],0);
const ratio=(n,d)=>!d?'—':(100*n/d).toFixed(1)+'%';
const tile=(k,v,t)=>`<div class="tile">${esc(k)}<b>${esc(v)}</b><small>${esc(t)}</small></div>`;
function table(title,heading,rows,paged=false,player=false){
 const cols=heading.split(' ');
 const idx=tables.push([title,cols,rows])-1;
 return `<article><div class="bar"><h2>${esc(title)}</h2><button data-save="${idx}">导出 CSV</button></div>${!rows.length?'<div class="empty">这段时间暂无记录</div>':`<div class="scroll"><table><thead><tr>${cols.map(h=>'<th>'+esc(h)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map((v,j)=>'<td>'+(player&&j===0?'<button data-player="'+esc(v)+'">'+esc(v)+'</button>':esc(v))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`}
 ${paged?`<div class="pair"><button data-step="-1" ${!offset?'disabled':''}>上一页</button><span>第 ${offset/(person?250:100)+1} 页</span><button data-step="1" ${(person?details.events.length<=250:data.players.length<=100)?'disabled':''}>下一页</button></div>`:''}</article>`;
}
function qualityView(){
 const q=data.quality;
 if(!q)return '';
 const rows=[['原始',q.raw],['剔除无开局对局',q.matched],['再剔除纯离页尾包',q.net]];
 return table('统计口径核对 · 所选区间','口径 访客 交互访客 交互开战人数 交互开战率 无效落点次数',
  rows.map(([label,r])=>[label,r.users,r.interactive,r.interactive_players,ratio(r.interactive_players,r.interactive),r.bad_zone]))+
  '<p>报表使用第三行，访客按浏览器去重。保留有进站记录的零点击访问。跨日对局回查开局，迟到的开局补报后自动恢复。残片也可能来自网络丢包。</p>';
}
function distribution(){
 if(!data.sources||!data.devices)return '';
 const labels={direct:'直接访问',same:'站内跳转',ios:'iOS',android:'Android',harmony:'鸿蒙',mac:'macOS',win:'Windows',
  linux:'Linux',other:'其他',wechat:'微信',zhihu:'知乎',douyin:'抖音',qq:'QQ',bilibili:'哔哩哔哩',weibo:'微博',
  browser:'浏览器','touch-sm':'触屏 · 小屏','touch-lg':'触屏 · 大屏',desk:'桌面'};
 const label=v=>Object.hasOwn(labels,v)?labels[v]:v;
 return '<h2>访客来源与终端机型分布</h2><p>按访次归因，各行独立去重。同一访客从多个入口参战会出现在多行。</p>'+
  table('来源域名','来源 UV 访次 参战人数',data.sources.map(r=>[label(r.source),r.users,r.visits,r.players]))+
  table('终端机型','系统 容器 交互档位 UV 访次 参战人数',data.devices.map(r=>[label(r.os),label(r.container),label(r.viewport),r.users,r.visits,r.players]));
}
function overview(){
 const t=data.totals;
 const dates=Array.from({length:data.span},(_,i)=>new Date(Date.parse(data.since)+86400000*i).toISOString().slice(0,10));
 const days=dates.map(d=>data.daily.find(row=>row.d===d)||{d,users:0,visits:0,players:0,starts:0,games:0,wins:0,active:0});
 const max=Math.max(1,...days.map(d=>d.users)),today=days.at(-1);
 return '<div class="cards">'+tile('今日 DAU',today.users,'今天新增 '+(data.cohorts.find(c=>c.d===data.day)?.fresh||0))+
 tile('区间访客',t.users,t.visits+' 次访问')+tile('实际开战人数',t.players,'开战率 '+ratio(t.players,t.users))+
 tile('有效交互访客',t.interactive,'区间内有按钮操作 · 去重')+
 tile('交互开战率',ratio(t.interactive_players,t.interactive),t.interactive_players+' / '+t.interactive+' 位交互访客开战')+
 tile('结算局数',t.games,'开局 '+t.starts+' · 认输 '+t.surrenders)+tile('人均活跃',t.users?duration(t.active/t.users/1000):'—','对战活跃 '+duration(t.fighting/1000))+
 tile('平均局长',t.games?duration(t.duration/t.games):'—','按结算时长统计')+'</div>'+
 '<article><h2>每日活跃人数</h2><div class="spark">'+days.map(d=>'<i title="'+d.d+' · '+d.users+' 人" style="height:'+Math.max(1,d.users*100/max)+'%"></i>').join('')+'</div><div class="bar"><small>'+data.since+'</small><small>'+data.day+'</small></div></article>'+
 distribution()+qualityView()+table('每日明细','日期 DAU 访问 开战人数 交互访客 交互开战人数 交互开战率 开局 结算 胜局 活跃时长',days.reverse().map(d=>[d.d,d.users,d.visits,d.players,d.interactive||0,d.interactive_players||0,ratio(d.interactive_players,d.interactive),d.starts,d.games,d.wins,duration(d.active/1000)]))
}
function desc(r){
 if(r.k==='enter'&&r.v==='forge-paid')return '强化完成 · '+r.x.split(':')[1]+' 张 · 上阵均级 '+r.n/8;
 if(r.k==='enter'&&r.v==='forge-offer')return '结算可强化 · '+r.n+' 张';
 if(r.k==='enter'&&r.v==='arrow-reminder')return '穿云箭提醒 · '+(r.x==='short'?'缺费':'停手')+' · '+(r.n/1000).toFixed(1)+' 秒';
 if(r.k==='enter' && r.v.startsWith('iaa-')){
   const phase={start:'开始播放',complete:'播放完成',paid:'奖励到账',cancel:'取消播放',blocked:'播前拦截',error:'播放异常','grant-error':'发奖失败'};
   return (phase[r.v.slice(4)]||'激励回执')+' · 关联点击 #'+r.x;
 }
 if(r.k==='pace_offer'||r.k==='pace_join')return (r.k==='pace_offer'?'结算推荐疾速':'从推荐进入疾速')+' · 第 '+r.n+' 关';
 if(r.k==='button')return [click(r.v),who(r.x)].filter(x=>x!=='—').join(' · ');
 if(['no_elixir','bad_zone','hand_only','breach','checkpoint'].includes(r.k))
   return [r.k==='breach'?r.v+' 冠':who(r.v),name(r.x),'第 '+(r.n/1000).toFixed(1)+' 秒'].filter(x=>x!=='—').join(' · ');
 if(['skill','item','deploy','summon','revive','detonate','charge','dash'].includes(r.k))return [who(r.v),r.k==='skill'?catalog.cards[r.v]?.skill:'',name(r.x),'第 '+(r.n/1000).toFixed(1)+' 秒'].filter(Boolean).join(' · ');
 if(r.k==='start')return name(r.v)+' · '+name(r.x)+' · '+r.n+' 关';
 if(r.k==='finish')return name(r.v)+' · '+r.x+' · '+duration(r.n);
 return [who(r.v),name(r.x)].filter(x=>x!=='—').join(' · ');
}
function badZoneView(){
 const z=data.bad_zone_compare;
 if(!z)return '';
 const cut=new Date(z.cutover+8*3600000).toISOString().slice(0,16).replace('T',' ');
 return table('边缘磁吸上线前后 · 无效落点（bad_zone）','开局时间 对局数 触发局数 触发率 触发次数 局均次数',
  [['切流前',z.before],['切流后',z.after]].map(([label,r])=>
   [label,r.starts,r.triggered,ratio(r.triggered,r.starts),r.events,r.per_game==null?'—':r.per_game.toFixed(2)]))+
  '<p>以北京时间 '+esc(cut)+' 为界，从这一分钟起开局计入切流后。按所选日期内的开局归组，含全部模式和未完赛对局。局均次数 = 无效落点总次数 ÷ 对局数。</p>'+
  '<p>同一局跨过切流点或午夜，仍按开局时间统计。客户端未上报版本号和触点位置，旧页面可能继续运行，也无法区分贴边误触与敌方禁区拦截。</p>';
}
function talentView(){
 const r=data.talent_return;
 if(!r)return '';
 const g=r.total;
 return '<article><h2>首胜后的第 2 关 · 天赋回流</h2><div class="cards">'+
  tile('首胜后点亮天赋',g.learned,ratio(g.learned,g.won)+' · 首胜 '+g.won+' 人')+
  tile('出征按钮点击率',ratio(g.clicked,g.shown),g.clicked+' 人点击 / '+g.shown+' 人看到')+
  tile('一键直达率',ratio(g.direct,g.shown),g.direct+' 人已从卡片开战')+
  tile('点亮后第 2 关开战率',ratio(g.returned,g.learned),g.returned+' 人 · 含其他入口')+'</div></article>'+
  table('按首胜日与阵营去重','阵营 首胜 点亮 展示 点击 直达 主动收起 点亮后开战 全路径开战',
    [['合计',g],['部落',r.horde],['联盟',r.alliance]].map(([side,p])=>
      [side,p.won,p.learned,p.shown,p.clicked,p.direct,p.study,p.returned,p.second]))+
  '<p>只计带新引导标记且有真实开局与胜利结算的首胜浏览器。可跨访问，同阵营普通或疾速第 2 关首次开局计一次。直达要求同次访问先点出征，再匹配同一对局的开局与回流事件。全路径包含跳过天赋。无分母显示 —。</p>';
}
function incentiveView(){
 const totals=data.incentives;
 if(!totals)return '';
 const slots=[['结算双倍',totals.double],['穿云箭补给',totals['ad-arrow']],['指定训练',totals.training]];
 return table('激励回执 · 按点击日归组','入口 点击 人数 开始 播完 到账 到账人数 点击到账率 演示到账 宿主到账',
   slots.map(([label,g])=>[label,g.clicks,g.users,g.started,g.completed,g.paid,g.paid_users,ratio(g.paid,g.clicks),g.demo,g.host]))+
  table('激励未到账与历史口径','入口 播前拦截 取消 播放异常 发奖失败 回执未齐 旧版点击',
   slots.map(([label,g])=>[label,g.blocked,g.cancel,g.error,g.grant_error,g.pending,g.legacy]))+
  '<p>同一次点击只计一次。开始按调用播放器计，播完以完成回调为准，到账以游戏发奖成功为准。未收到完整回执的尝试不推断取消。旧版点击单列，不计入转化率。演示到账不代表广告收入。</p>';
}
function progressionView(){
 const p=data.progression;
 if(!p)return '';
 const rows=[1,0].map(used=>{
   const r=p.arrows.find(g=>g.used===used)||{starts:0,users:0,finished:0,won:0,surrendered:0,reminded:0};
   return [used?'已放箭':'未放箭',r.users,r.starts,r.reminded,r.finished,ratio(r.finished,r.starts),r.won,r.surrendered];
 });
 const f=p.forge;
 return table('穿云箭首关完赛对照','首关 人数 开局 二次提醒 正常完赛 完赛率 胜利 认输',rows)+
   '<p>按开局日统计普通及疾速首关，含重试。仅计我方实际放箭，正常完赛排除认输。同一人可进入两组，差异不代表因果。</p>'+
   '<div class="cards">'+tile('结算强化提示',p.offers+' 局',p.offer_users+' 人看到入口')+
   tile('一键强化上阵卡',f.result.paid+' 局',f.result.users+' 人完成')+
   tile('强化成功人数',f.all.users+' 人','共强化 '+f.all.cards+' 张次')+
   tile('操作后上阵均级',f.all.mean??'—','按成功回执平均')+'</div>'+
   table('碎片强化触达回执','入口 点击人数 点击 成功人数 成功回执 强化张次 上阵均级 旧版点击',
    [['结算强化',f.result],['卡组强化',f.deck],['单卡直升',f.max],['升一级',f.upgrade],['合计',f.all]]
      .map(([k,r])=>[k,r.click_users,r.clicks,r.users,r.paid,r.cards,r.mean??'—',r.legacy]))+
   '<p>按事件日统计。均级按每次成功后上阵的八张卡计算。旧版点击没有等级回执，单列保留。</p>';
}
function openingView(){
 const invite=data.invites||{offers:0,clicks:0,starts:0,finishes:0};
 const current=data.invites_since;
 const rows=data.openings||[], latest=rows.filter(r=>r.version), n=k=>sum(latest.filter(r=>r.version===1),k);
 const sec=v=>v==null?'—':v+' 秒', v=r=>['旧版','标准 v2','疾速 v3'][r.version]||'未知';
 return '<div class="cards">'+tile('标准 v2 首关开局',n('starts'),'下列指标仅统计标准 v2，含重试')+
  tile('10 秒内下牌',ratio(n('within10'),n('starts')),n('within10')+' 局成功部署手牌')+
  tile('首关完赛率',ratio(n('finished'),n('starts')),n('finished')+' 局正常结算 · 目标 75%')+
  tile('攻破守卫塔',n('towers'),'完成过破塔的局数')+'</div>'+
  progressionView()+talentView()+incentiveView()+badZoneView()+
  (current?table('疾速推荐 · 按原局归组','口径 推荐局数 点击尝试 实际开战 正常完赛 开战率',
    [['51974c7 上线后 · 第 2 关起',current],['所选区间 · 含首关',invite]].map(([label,g])=>
      [label,g.offers,g.clicks,g.starts,g.finishes,ratio(g.starts,g.offers)]))+
    '<p>按推荐日归组。新口径要求原普通战役于北京时间 2026-12-13 15:10 起开局，原关和目标关均至少为第 2 关。排除旧版首关胜利推荐。客户端未上报构建号，部分旧页面可能仍在使用。</p>':'')+
  '<article><h2>普通战役结算 → 疾速体验 · 全部关卡</h2><div class="cards">'+
  tile('推荐局数',invite.offers,'按标准战役结算日归组')+tile('点击尝试',invite.clicks,'按推荐局去重')+
  tile('实际开战',invite.starts,'转化率 '+ratio(invite.starts,invite.offers))+
  tile('正常完赛',invite.finishes,'完赛率 '+ratio(invite.finishes,invite.starts))+
  '</div><p>涵盖各关，排除直接链接和手动切换。下表仅统计第一关，标准与疾速由玩家自选。</p></article>'+
  table('首关结果','版本 阵营 人数 开局 部署 完赛 完赛率 胜局 平均胜局 认输 离页 未知',
   rows.map(r=>[v(r),name(r.f),r.players,r.starts,r.deployed,r.finished,ratio(r.finished,r.starts),r.wins,sec(r.win_sec),r.surrender,r.departed,r.unknown]))+
  table('首张手牌与破塔','版本 阵营 开局 费用不足 无效落点 仅选牌 首次下牌 破塔局数 首次破塔',
   latest.map(r=>[v(r),name(r.f),r.starts,r.no_elixir,r.bad_zone,r.hand_only,sec(r.first_sec),r.towers,sec(r.tower_sec)]))+
  '<p>首张手牌前各提示按局去重，可重叠。仅选牌指选牌后满 3 秒仍未尝试落点。时间取发生该行为的对局平均值。离页含刷新，未知含进行中与中断。</p>'+
  table('首关结算','版本 阵营 结算 双倍点击 已发双倍 评价',latest.map(r=>[v(r),name(r.f),r.finished+r.surrender,r.clicked,r.rewarded,r.voted]))+
  table('全部模式 · 操作与奖励','事件 对象 次数 人数 局数',(data.risks||[]).map(r=>[name(r.k),who(r.v),r.total,r.users,r.games]))+
  '<p>费用不足包括预选。成功发放包含演示奖励，不代表广告收入。</p>';
}
function section(){
 if(person)return '<button data-back="1">‹ 返回玩家</button>　'+esc(person)+
  table('访问记录','进入 最近活动 活跃 开局 结算 会话',details.sessions.map(r=>[stamp(r.a),stamp(r.b),duration(r.active/1000),r.starts,r.finished,r.s.slice(0,8)]))+
  table('操作时间线','时间 会话 对局 页面 阵营 事件 详情',details.events.slice(0,250).map(r=>[stamp(r.t),r.s.slice(0,8),r.m.slice(0,8)||'—',name(r.p),name(r.f),name(r.k),desc(r)]),true);
 if(tab===0)return overview();
 if(tab===6)return openingView();
 if(tab===1)return '<p>点击编号查看会话和每局操作。时间仅包括所选日期。</p>'+
 table('匿名玩家','浏览器编号 首次活动 最近活动 访问 活跃 开局 结算 获胜 点击 我方战技',data.players.slice(0,100).map(r=>[r.u,stamp(r.a),stamp(r.b),r.visits,duration(r.active/1000),r.starts,r.games,r.wins,r.taps,r.skills]),true,true);
 if(tab===2)return '<div class="cards">'+tile('提交体验的对局',sum(data.votes,'total'),'改选只记最后一次')+tile('记录到的开局',data.totals.starts,'中断与进行中不计完赛')+'</div>'+
 table('这一局打得怎么样','反馈 局数 反馈人数 票数占比',data.votes.map(r=>[name(r.v),r.total,r.users,ratio(r.total,sum(data.votes,'total'))]))+
 (data.pvp?.lobby_users!=null?table('联机意向 · 点击次数与开厅人数','开厅人数 开厅次数 好友房 排位 收起 结算挂旗 热身 回放',[[data.pvp.lobby_users,data.pvp.lobby_opens,data.pvp.room_clicks,data.pvp.match_clicks,data.pvp.bg_clicks,data.pvp.queue_next_clicks??0,data.pvp.warmup_clicks,data.pvp.replay_opens]]):'')+
 (data.pvp?table('真人联机 · 按玩家席位计数','玩家 开战 完赛 胜 负 平 平均延迟',[[data.pvp.players,data.pvp.seats,data.pvp.finished,data.pvp.wins,data.pvp.losses,data.pvp.draws,data.pvp.rtt==null?'—':data.pvp.rtt+' ms']]):'')+
 (data.instructors?table('AI 教官陪练 · 真人接战不计胜负','玩家 开战 完赛 胜 负 平 真人接战 换教官',
  [[data.instructors.players,data.instructors.seats,data.instructors.finished,data.instructors.wins,data.instructors.losses,data.instructors.draws,data.instructors.preempted,data.instructors.rematches]]):'')+
 table('模式与关卡','模式 地图 关卡 阵营 开局 结算 胜率 认输 平均局长',data.modes.map(r=>[name(r.v),name(r.x),r.n,name(r.f),r.starts,r.games,ratio(r.wins,r.games),r.surrenders,duration(r.duration)]));
 if(tab===3)return table('每个按钮的使用情况','按钮 入口 参数 事件名 点击 人数',data.actions.map(r=>[click(r.v),name(r.p),who(r.x),r.v,r.total,r.users]));
 if(tab===4)return table('按模式查看样本 · 同局同牌只计一次','模式 卡牌 完赛局数 使用人数 胜局 观察进度',
    (data.samples||[]).map(r=>[name(r.mode),who(r.card),r.games,r.players,r.wins,r.games>=50?'已满 50 局':r.games+' / 50']))+
  '<p>只统计玩家成功打出该牌且正常结算的对局。援军、召唤、演示与认输不计。胜局数受关卡和其他卡牌影响。</p>'+
  ['ally','enemy',''].map(side=>table(side===''?'独立演示，不计入施法':name(side)+' · 实战记录','类型 卡牌或道具 战技 次数 触达人数 对局',data.units.filter(r=>r.x===side).map(r=>[name(r.k),who(r.v),r.k==='skill'?catalog.cards[r.v]?.skill:'—',r.total,r.users,r.games]))).join('');
 return '<p>每行按首次进入日分组。第 N 个自然日再次活跃的人数 ÷ 当天新增人数。当天数据仍在累计。</p>'+
 table('新玩家回访','首次进入 新增 次日 第3天 第7天 第14天 第30天',data.cohorts.map(r=>[r.d,r.fresh,...[1,3,7,14,30].map(n=>r['r'+n]===null?'未到期':ratio(r['r'+n],r.fresh)+' ('+r['r'+n]+'/'+r.fresh+')')]));
}
async function load(){
 const ticket=++seq;
 el('note').className='';el('note').textContent='正在更新…';el('csv').disabled=true;
 try{
  const q=new URLSearchParams({days:el('period').value,user:person,offset:String(offset)});
  const res=await fetch('/api/report?'+q,{cache:'no-store',signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error();
  const rows=await res.json();if(ticket!==seq)return;
  if(person) details=rows;else data=rows;
  tables=[];
  el('tabs').innerHTML=tabs.map((n,i)=>'<button data-tab="'+i+'" class="'+(tab===i?'current':'')+'">'+n+'</button>').join('');
  el('body').innerHTML=section();
  el('origin').textContent=rows.host;
  el('note').textContent=rows.since+' — '+rows.day+'　更新于 '+stamp(rows.ts);
  el('csv').disabled=false;
 }catch(e){if(ticket!==seq)return;el('note').className='error';el('note').textContent='读取失败。请检查本机统计通道后点击刷新。'}
}
function save(list){
 const safe=v=>'"'+(/^[=+@-]/.test(String(v))?"'":'')+String(v??'').replaceAll('"','""')+'"';
 const body=list.map(([title,cols,rows])=>[[title],cols,...rows].map(row=>row.map(safe).join(',')).join('\r\n')).join('\r\n\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+body],{type:'text/csv;charset=utf-8'}));a.download='战线-'+tabs[tab]+'-'+(details&&person?details.day:data.day)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 const d=b.dataset;
 if(d.tab){tab=Number(d.tab);person='';offset=0;history.replaceState(null,'','#'+(tab===6?'opening':tab===4?'samples':tab===5?'retention':'tab-'+tab))}
 else if(d.player){person=d.player;offset=0}
 else if(d.back){person='';offset=0}
 else if(d.step){offset=Math.max(0,offset+(person?250:100)*Number(d.step))}
 else if(d.save)return save([tables[Number(d.save)]]);
 else if(b.id==='csv')return save(tables);
 else if(b.id!=='refresh')return;
 load()
});
el('period').onchange=()=>{offset=0;load()};
fetch('/catalog.json').then(r=>r.json()).then(c=>catalog=c).finally(load);
