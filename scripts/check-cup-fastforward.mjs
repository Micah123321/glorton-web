import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const url='http://127.0.0.1:5173',save='glorton-form-cup-v1';
assert.equal(process.env.CUP_PARITY_ISOLATED,'1');
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER});
const report=[];
async function open(storageState){
  const ctx=await browser.newContext({storageState,serviceWorkers:'block'});
  await ctx.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==url||u.pathname.startsWith('/api/')||route.request().method()!=='GET')return route.abort();
    return route.continue();
  });
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);await page.locator('[data-action=tournament]').click();
  return {ctx,page,errors};
}
async function play(initial,action){
  const {ctx,page,errors}=await open(initial);
  try{
    await page.evaluate(async action=>{
      const {ArenaEngine}=await import('/src/game/engine.ts');
      const {judgeCupGame}=await import('/src/tournament-battle.ts');
      const step=ArenaEngine.prototype.step;
      const audit=window.cupAudit={frames:0,start:0,rounds:[]};
      document.addEventListener('click',e=>{
        if(e.target.closest('[data-cup='+action+']'))audit.start=performance.now();
      },{capture:true});
      // Read the terminal state before the live results modal pauses its engine.
      ArenaEngine.prototype.step=function(...args){
        const result=step.apply(this,args);audit.frames++;
        const outcome=judgeCupGame(this,audit.rounds.length);
        if(outcome!==null)audit.rounds.push({frames:audit.frames,hash:this.stateHash(),outcome,
          gameMs:this.timeMs,stocks:this.fighters.map(f=>f.stocks),damage:this.fighters.map(f=>f.damage),
          seed:this.config.seed,wallMs:Math.round(performance.now()-audit.start)});
        return result;
      };
    },action);
    await page.locator('[data-cup='+action+'][data-value="0"]').click();
    for(;;){
      await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).games[0].length||
        window.cupAudit.rounds.at(-1)?.outcome==='tie'&&document.querySelector('[data-cup=next]'),save,{timeout:370000});
      const state=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),save);
      if(state.games[0].length){
        const audit=await page.evaluate(()=>window.cupAudit);
        assert.ok(audit.start&&audit.frames>0&&audit.rounds.length);assert.deepEqual(errors,[]);
        await page.reload();await page.locator('[data-action=tournament]').click();
        assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),save),state);
        assert.equal(await page.locator('article.cup-match').first().locator('.cup-win').count(),1);
        return {games:state.games,rounds:audit.rounds};
      }
      assert.equal(action,'match');await page.locator('[data-cup=next]').click();
    }
  }finally{await ctx.close();}
}
try{
  for(const format of ['solo','duos']){
    const {ctx,page}=await open();
    if(format==='duos')await page.locator('[data-cup=format][data-value=duos]').click();
    // Fix the draw only; neither branch changes clocks, inputs or combat RNG.
    await page.evaluate(()=>{const get=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=a=>{
      if(a instanceof Uint32Array&&a.length===1){a[0]=42;return a;}return get(a);};});
    await page.locator('[data-cup=draw]').click();const initial=await ctx.storageState();await ctx.close();
    const quick=await play(initial,'quick'),live=await play(initial,'match');
    const states=r=>r.rounds.map(({wallMs,...end})=>end);
    assert.deepEqual(states(quick),states(live));assert.deepEqual(quick.games,live.games);
    assert.equal(quick.games.flat().length,1);assert.ok(quick.rounds.at(-1).wallMs<live.rounds.at(-1).wallMs);
    const row={format,winner:quick.games[0][0],quick:quick.rounds,live:live.rounds};
    report.push(row);console.log(JSON.stringify(row));
  }
  await writeFile('artifacts/quick-parity.json',JSON.stringify(report,null,2));
}finally{await browser.close();}
