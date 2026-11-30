import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {idleInput, type CharacterId, type ControlInput, type Fighter} from './model';

const characters:CharacterId[] = ['strawberry','peach','trash','coffee','default','aubergine'];
const rates = [25, 1000 / 60];
// Acceptance values in world units per 100ms, independent of production scale constants.
const travel:Record<CharacterId,number> = {strawberry:19.2,peach:19.2,trash:15.36,coffee:24,default:19.2,aubergine:23.04};
const durations = {punch:160,runPunch:320,airPunch:800/3,uppercut:560/3} as const;
const near = (actual:number, expected:number, message='') => assert.ok(Math.abs(actual-expected)<1e-6, message+' '+actual+' != '+expected);

// Synthetic geometry and combatants only. The parent owns isolated test execution.
function arena(character:CharacterId, rate:number):ArenaEngine {
  const e = new ArenaEngine({mode:'versus',characters:[character,'peach'],stocks:9,seed:71,ai:[false,false],itemFrequency:0,rule:'time',timeLimitMs:0},rate);
  e.phase = 'playing';
  e.platforms = [{id:'floor',x:0,y:200,width:1100,height:10,oneWay:true,dx:0,dy:0}];
  (e as unknown as {updatePlatforms():void}).updatePlatforms = () => {};
  e.fighters.forEach((f,i) => Object.assign(f,{x:i?1050:550,y:200,vx:0,vy:0,facing:1,grounded:true,platformId:'floor',state:'idle',action:'none',actionMs:0,actionFrame:0,spawnMs:0,superSpecialCooldownMs:0,invulnerableMs:i?100000:0,stunMs:0,hitstopMs:0,combo:2}));
  return e;
}
const tick = (e:ArenaEngine, patch:Partial<ControlInput>={}) => e.step([{...idleInput(),...patch},idleInput()]);
const direction = (facing:1|-1):Partial<ControlInput> => facing===1?{right:true}:{left:true};
const airborne = (f:Fighter) => Object.assign(f,{y:50,grounded:false,platformId:null,vy:0,jumpCount:1});
function until(e:ArenaEngine, done:()=>boolean, patch:Partial<ControlInput>={}, maxSteps=200):void {
  for(let i=0;i<maxSteps&&!done();i++) tick(e,patch);
  assert.ok(done(),'condition must complete within '+maxSteps+' steps');
}
const cast = (e:ArenaEngine) => tick(e,{special:true,downModifier:true,superDirection:1});
const frozen = (e:ArenaEngine) => e.effects.some(effect=>effect.kind==='superCast');
const thaw = (e:ArenaEngine, patch:Partial<ControlInput>={}) => until(e,()=>!frozen(e),patch,40);

for(const rate of rates) {
  for(const character of characters) {
    for(const mode of ['ground','air','airPunch','special'] as const) {
      test('movement preserves character speed at 1.2x: '+character+' '+mode+' '+rate,()=>{
        for(const facing of [-1,1] as const) {
          const e=arena(character,rate), f=e.fighters[0];
          if(mode!=='ground') airborne(f);
          if(mode==='airPunch'||mode==='special') tick(e,mode==='airPunch'?{punch:true}:{special:true});
          const x=f.x;
          for(let i=0;i<Math.round(100/rate);i++) tick(e,direction(facing));
          near((f.x-x)*facing,travel[character]);
          assert.equal(f.facing,mode==='special'?1:facing);
          if(mode==='airPunch'||mode==='special') assert.equal(f.action,mode);
        }
      });
    }
    for(const action of Object.keys(durations) as (keyof typeof durations)[]) {
      test('basic recovery uses 1.25x playback and real milliseconds: '+character+' '+action+' '+rate,()=>{
        const e=arena(character,rate), f=e.fighters[0];
        if(action==='airPunch') airborne(f);
        const input:Partial<ControlInput>={punch:true,...(action==='runPunch'?{right:true}:{}),...(action==='uppercut'?{upModifier:true}:{})};
        tick(e,input);
        assert.equal(f.action,action);
        near(f.actionMs,rate);
        until(e,()=>f.action==='none');
        assert.ok(e.timeMs+1e-7>=durations[action]);
        assert.ok(e.timeMs-durations[action]<rate+1e-7,'recovery must end on the first eligible step');
        const x=f.x;
        tick(e,{left:true});
        assert.ok(f.x<x,'movement resumes immediately after recovery');
      });
    }
    test('only up special turns during casting without changing recovery lift: '+character+' '+rate,()=>{
      for(const action of ['special','upSpecial','downSpecial'] as const) {
        const e=arena(character,rate), baseline=arena(character,rate);
        const input:Partial<ControlInput>={special:true,...(action==='upSpecial'?{upModifier:true}:{}),...(action==='downSpecial'?{downModifier:true,superDirection:0 as const}:{})};
        tick(e,input); tick(baseline,input);
        const f=e.fighters[0], original=baseline.fighters[0];
        tick(e,{left:true}); tick(baseline);
        assert.equal(f.action,action);
        assert.equal(f.facing,action==='upSpecial'?-1:1);
        near(f.y,original.y); near(f.vy,original.vy);
        near(f.actionMs,original.actionMs);
        near(f.downSpecialCooldownMs,original.downSpecialCooldownMs);
        tick(e,{right:true});
        assert.equal(f.facing,1);
      }
    });
    test('super freeze locks caster direction and pauses world and cooldowns: '+character+' '+rate,()=>{
      const e=arena(character,rate); cast(e);
      assert.ok(frozen(e));
      const f=e.fighters[0], before={x:f.x,y:f.y,vx:f.vx,vy:f.vy,actionMs:f.actionMs,down:f.downSpecialCooldownMs,super:f.superSpecialCooldownMs,time:e.timeMs};
      const projectiles=JSON.parse(JSON.stringify(e.projectiles));
      const ages=e.superAttacks.map(a=>a.ageMs);
      let frames=0;
      while(frozen(e)&&frames<40) {
        tick(e,{left:true}); frames++;
        assert.equal(f.facing,1);
        assert.deepEqual({x:f.x,y:f.y,vx:f.vx,vy:f.vy,actionMs:f.actionMs,down:f.downSpecialCooldownMs,super:f.superSpecialCooldownMs,time:e.timeMs},before);
        assert.deepEqual(e.projectiles,projectiles);
        assert.deepEqual(e.superAttacks.map(a=>a.ageMs),ages);
      }
      near(frames*rate,500);
      assert.equal(frozen(e),false);
      tick(e); near(e.timeMs,before.time+rate);
    });
    test('locked direction during a super cut-in survives JSON replay: '+character+' '+rate,()=>{
      const original=arena(character,rate); cast(original); tick(original,{left:true});
      const restored=arena(character,rate);
      restored.importState(JSON.parse(JSON.stringify(original.exportState())));
      for(let frame=0;frame<100;frame++) {
        const input:Partial<ControlInput>=frame<12?{left:true}:frame<24?{right:true}:frame===75?{punch:true}:{};
        tick(original,input); tick(restored,input);
        if(original.fighters[0].action==='superSpecial') assert.equal(original.fighters[0].facing,1);
        assert.equal(restored.stateHash(),original.stateHash(),'replay frame '+frame);
      }
    });
  }

  test('punch hit window accelerates without increasing damage: '+rate,()=>{
    const e=arena('peach',rate), target=e.fighters[1];
    Object.assign(target,{x:580,invulnerableMs:0});
    tick(e,{punch:true});
    until(e,()=>target.damage>0);
    assert.equal(target.damage,5);
    assert.ok(e.timeMs+1e-7>=160/3);
    assert.ok(e.timeMs-160/3<rate+1e-7,'frame-three hit must arrive at 53.33ms, rounded to one step');
  });

  for(const character of ['peach','trash','coffee','default','aubergine'] as const) {
    for(const facing of [-1,1] as const) test('ordinary projectile locks windup and keeps launch direction: '+character+' '+facing+' '+rate,()=>{
      const e=arena(character,rate), f=e.fighters[0]; f.facing=facing===1?-1:1;
      tick(e,{special:true,...direction(facing)});
      assert.equal(e.projectiles.length,0);
      tick(e,direction(facing===1?-1:1)); assert.equal(f.facing,facing);
      until(e,()=>e.projectiles.length>0);
      const shots=[...e.projectiles];
      assert.ok(shots.every(p=>p.vx*facing>0));
      const before=shots.map(p=>({id:p.id,x:p.x,vx:p.vx}));
      tick(e,direction(facing===1?-1:1));
      for(const p of before) {
        const live=e.projectiles.find(s=>s.id===p.id); assert.ok(live);
        near(live.vx,p.vx); assert.ok((live.x-p.x)*facing>0);
      }
      assert.equal(e.events.filter(event=>event.kind==='shoot').length,1);
    });
  }

  test('coffee down dash locks direction without changing dash speed or cooldown: '+rate,()=>{
    const e=arena('coffee',rate), f=e.fighters[0];
    tick(e,{special:true,downModifier:true,superDirection:0});
    until(e,()=>f.vx>0);
    const x=f.x, cooldown=f.downSpecialCooldownMs;
    tick(e,{left:true});
    assert.equal(f.facing,1); assert.ok(f.x>x); near(f.vx,12);
    near(f.downSpecialCooldownMs,cooldown-rate);
    const left=f.x; tick(e,{right:true}); assert.ok(f.x>left); near(f.vx,12);
  });

  test('electric super dash locks direction through freeze and mid-dash input: '+rate,()=>{
    const e=arena('default',rate), f=e.fighters[0]; cast(e); thaw(e,{left:true});
    const x=f.x; tick(e,{left:true}); assert.ok(f.x>x); assert.equal(f.facing,1);
    const next=f.x; tick(e,{right:true}); assert.ok(f.x>next);
    assert.equal(f.action,'superSpecial');
  });

  test('coffee super charge locks direction and released bomb remains independent: '+rate,()=>{
    const e=arena('coffee',rate); cast(e); thaw(e,{left:true});
    const bomb=e.superAttacks.find(a=>a.kind==='coffeeBomb'); assert.ok(bomb?.charging);
    tick(e,{right:true}); assert.equal(e.fighters[0].facing,1);
    tick(e,{left:true}); assert.equal(e.fighters[0].facing,1);
    until(e,()=>!bomb.charging);
    assert.ok(bomb.vx>0); const x=bomb.x, vx=bomb.vx;
    tick(e,{left:true}); assert.equal(e.fighters[0].facing,1);
    near(bomb.vx,vx); assert.ok(bomb.x>x);
  });

  test('strawberry super beam keeps its live hit area on the starting side: '+rate,()=>{
    const e=arena('strawberry',rate); cast(e); thaw(e);
    const target=e.fighters[1]; Object.assign(target,{x:470,y:200,invulnerableMs:0});
    tick(e,{left:true});
    assert.equal(e.fighters[0].facing,1);
    assert.equal(target.damage,0,'left-side target must stay outside the locked beam');
    target.x=630; tick(e,{left:true});
    assert.equal(target.damage,34,'right-side target must be struck by the locked beam');
  });

  test('aubergine super locks every wave to the starting direction despite opposite input: '+rate,()=>{
    const e=arena('aubergine',rate); cast(e); thaw(e);
    until(e,()=>e.projectiles.some(p=>p.rainSuper));
    const first=e.projectiles.filter(p=>p.rainSuper), ids=new Set(first.map(p=>p.id));
    assert.equal(first.length,5); assert.ok(first.every(p=>p.vx>0));
    const oldX=first.map(p=>p.x);
    tick(e,{left:true}); assert.equal(e.fighters[0].facing,1);
    for(let i=0;i<first.length;i++) {assert.ok(first[i].vx>0); assert.ok(first[i].x>oldX[i]);}
    until(e,()=>e.projectiles.some(p=>p.rainSuper&&!ids.has(p.id)));
    const next=e.projectiles.filter(p=>p.rainSuper&&!ids.has(p.id));
    assert.equal(next.length,5); assert.ok(next.every(p=>p.vx>0));
  });

  test('ordinary special stays direction-locked during stun and attacker impact pause: '+rate,()=>{
    for(const lock of ['stunMs','hitstopMs'] as const) {
      const e=arena('peach',rate), f=e.fighters[0]; tick(e,{special:true});
      f[lock]=100; tick(e,{left:true}); assert.equal(f.facing,1);
    }
  });
}

for(const rate of rates)test('electric dash retains full 420-unit reach after its cut-in: '+rate,()=>{
 const e=arena('default',rate),f=e.fighters[0];Object.assign(f,{x:250});cast(e);thaw(e);until(e,()=>!e.superAttacks.some(a=>a.kind==='electricDash'));near(f.x,670);
});
test('old movement-rules snapshots are rejected explicitly',()=>{const e=arena('peach',rates[0]),state=e.exportState();assert.throws(()=>e.importState(JSON.parse(JSON.stringify({...state,version:1}))),/Incompatible/);});
test('airborne ordinary beam visual follows movement with its starting direction',()=>{const e=arena('strawberry',rates[1]),f=e.fighters[0];airborne(f);tick(e,{special:true});until(e,()=>e.effects.some(f=>f.kind==='beam'));tick(e,{left:true});for(let i=0;i<2;i++){const beam=e.effects.find(f=>f.kind==='beam')!;near(beam.x,f.x+20);near(beam.y,f.y-24);assert.equal(beam.facing,1);tick(e);}});

test('40Hz and 60Hz movement and jump arcs agree after equal elapsed time',()=>{
  for(const character of characters) {
    const engines=rates.map(rate=>arena(character,rate));
    for(let i=0;i<engines.length;i++) {
      const e=engines[i]; tick(e,{jump:true,right:true});
      for(let frame=1;frame<Math.round(300/rates[i]);frame++) tick(e,{right:true});
    }
    const [a,b]=engines.map(e=>e.fighters[0]);
    near(a.x,b.x); near(a.y,b.y); near(a.vy,b.vy);
    near(a.x-550,travel[character]*3);
  }
});
