import {test,expect,type Page} from '@playwright/test';
import {ONLINE_VERSION,defaultRoomRules,type MatchStart} from '../src/online-protocol';

const match:MatchStart={id:'ranking-fixture',startAt:0,config:{mode:'versus',stage:'rooftop',characters:['default','coffee','peach'],ai:[false,false,false],teams:[0,1,2],skins:['red','blue','green'],stocks:1,rule:'stock',seed:82,itemFrequency:0,starItems:false},players:['Alpha','Bravo','Charlie'].map((name,seat)=>({id:'ranking-'+seat,name,character:(['default','coffee','peach'] as const)[seat],team:seat,ready:true,connected:true,seat}))};
async function startFixture(page:Page,seat:number){
  await page.route('**/api/rooms',route=>route.fulfill({status:201,json:{code:'RANKTEST',memberId:match.players[seat].id,token:'fixture-'+seat,version:ONLINE_VERSION}}));
  await page.routeWebSocket('**/api/rooms/*/socket',socket=>socket.onMessage(raw=>{
    const message=JSON.parse(String(raw));
    if(message.type==='hello')socket.send(JSON.stringify({type:'room',serverTime:Date.now(),room:{code:'RANKTEST',revision:1,hostId:match.players[0].id,phase:'lobby',members:match.players,rules:{...defaultRoomRules(),stocks:1,itemFrequency:0},match:null}}));
    if(message.type==='ping')socket.send(JSON.stringify({type:'pong',sent:message.sent,serverTime:Date.now()}));
  }));
  await page.goto('/');await page.locator('[data-action=online]').click();await page.locator('#online-name').fill(match.players[seat].name);await page.locator('[data-online-action=create]').click();
  await page.waitForFunction(()=>(window as any).__ARENA__?.online.client.connected);
  await expect(page.locator('.online-view')).toContainText('Charlie');
  await page.evaluate(async match=>{
    const assetsPath='/src/game/original-assets.ts',scenesPath='/src/game/original-scenes.ts';
    const [assets,scenes]=await Promise.all([import(assetsPath),import(scenesPath)]);
    await Promise.all([assets.loadOriginalAssets(match.config.characters.map((character,i)=>({character,skin:match.config.skins?.[i]})),false,false),scenes.loadOriginalScenes(match.config.stage)]);
    (window as any).__ARENA__.online.client.onMessage({type:'start',match:{...match,startAt:Date.now()},serverTime:Date.now()});
  },match);
  await page.waitForFunction(()=>(window as any).__ARENA__?.online.session);
}

test('confirmed three-player snapshots render ranks 1/2/3 after resurrection and correction',async({browser})=>{
  test.setTimeout(60000);
  const contexts=await Promise.all([0,1,2].map(()=>browser.newContext({viewport:{width:1440,height:1000}})));
  const pages=await Promise.all(contexts.map(c=>c.newPage())),errors:string[]=[];
  for(const page of pages){page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});}
  try{
    await Promise.all(pages.map((p,i)=>startFixture(p,i)));
    for(const page of pages)await page.evaluate(()=>{
      const api=(window as any).__ARENA__,client=api.online.client,session=api.online.session;
      // Synthetic server snapshots traverse the real message, reconciliation and modal flow.
      const frame=session.frame+600,baseline=api.engine.exportState();
      baseline.phase='playing';baseline.countdownMs=0;baseline.winner=null;
      baseline.fighters.forEach((f:any,i:number)=>Object.assign(f,{stocks:1,state:'idle',x:440+i*100,y:254.05,vx:0,vy:0,grounded:true,platformId:'roof',action:'none',spawnMs:0,invulnerableMs:0}));
      const send=(at:number,stocks:number[],finished=false)=>{const state=structuredClone(baseline);state.timeMs=at*api.stepMs;state.fighters.forEach((f:any,i:number)=>{f.stocks=stocks[i];if(!f.stocks){f.state='eliminated';f.deaths=1;}});if(finished){state.phase='finished';state.winner=0;state.winners=[0];state.winningTeam=0;}client.onMessage({type:'snapshot',matchId:api.online.match.id,frame:at,state,finished});};
      send(frame,[1,0,1]);send(frame+10,[1,1,1]);send(frame+20,[1,1,0]);send(frame+30,[1,0,0],true);
    });
    for(const page of pages){
      await expect(page.getByRole('dialog',{name:'对局结果'})).toBeVisible();
      await expect(page.locator('.result-table tbody tr')).toHaveCount(3);
      expect(await page.locator('.result-table tbody tr').evaluateAll(rows=>rows.map(row=>({rank:row.getAttribute('data-rank'),seat:row.getAttribute('data-player')})))).toEqual([{rank:'1',seat:'0'},{rank:'2',seat:'1'},{rank:'3',seat:'2'}]);
    }
    await pages[0].screenshot({path:'artifacts/ranking-desktop.png',fullPage:true});
    await pages[1].setViewportSize({width:390,height:844});await pages[1].screenshot({path:'artifacts/ranking-mobile.png',fullPage:true});
    expect(await pages[1].evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(errors).toEqual([]);
  }finally{await Promise.all(contexts.map(c=>c.close()));}
});

test('reconnected seats render distinct ranks when their first authoritative snapshot is already finished',async({browser})=>{
  test.setTimeout(60000);
  const contexts=await Promise.all([0,1,2].map(()=>browser.newContext({viewport:{width:1440,height:1000}})));
  const pages=await Promise.all(contexts.map(c=>c.newPage())),errors:string[]=[];
  for(const page of pages){page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});}
  try{
    await Promise.all(pages.map((page,seat)=>startFixture(page,seat)));
    for(const page of pages)await page.evaluate(()=>{
      const api=(window as any).__ARENA__,session=api.online.session,state=api.engine.exportState();
      state.phase='finished';state.countdownMs=0;state.timeMs=5000;state.winner=0;state.winners=[0];state.winningTeam=0;
      state.fighters.forEach((f:any,i:number)=>{
        Object.assign(f,{stocks:i===0?1:0,state:i===0?'idle':'eliminated',action:'none',vx:0,vy:0,spawnMs:0,invulnerableMs:0});
        if(i>0)f.eliminatedAtMs=i===1?4200:1600;
      });
      const message={type:'snapshot',matchId:api.online.match.id,frame:session.frame+600,state,finished:true,serverTime:Date.now()};
      api.online.client.onMessage(message);api.online.client.onMessage(message);
    });
    for(const page of pages){
      await expect(page.getByRole('dialog',{name:'对局结果'})).toBeVisible();
      expect(await page.locator('.result-table tbody tr').evaluateAll(rows=>rows.map(row=>({rank:row.getAttribute('data-rank'),seat:row.getAttribute('data-player')})))).toEqual([{rank:'1',seat:'0'},{rank:'2',seat:'1'},{rank:'3',seat:'2'}]);
    }
    await pages[0].screenshot({path:'artifacts/reconnect-ranking-desktop.png',fullPage:true});
    await pages[2].setViewportSize({width:390,height:844});
    await pages[2].screenshot({path:'artifacts/reconnect-ranking-mobile.png',fullPage:true});
    expect(await pages[2].evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    expect(errors).toEqual([]);
  }finally{await Promise.all(contexts.map(c=>c.close()));}
});
