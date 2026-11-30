import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {landingCases, launchCase, replayLanding, runLanding} from '../../scripts/measure-landing-evasion';

const variant=process.env.ARENA_LANDING_EVASION_VARIANT ?? 'new';
assert.ok(variant==='baseline'||variant==='new','Expected baseline|new');
const cases=landingCases();
for (const c of cases) test('real launch and legal descent: '+c.id,()=>{
  const captured=launchCase(c), active=runLanding(c,'native',false,true,captured);
  assert.equal(active.initial[1].vx,0);
  assert.equal(active.initial[1].vy,0);
  assert.ok(active.launch.after.damage>active.launch.damageBefore);
  assert.ok(active.launch.after.stunMs>0 && active.launch.after.hitstopMs>0);
  if(c.launch==='uppercut') {
    assert.equal(active.launch.attackerAction,'uppercut');
    assert.ok(Math.abs(active.launch.after.vx)<1e-6,'No invented horizontal launch velocity');
  }
  for(const frame of active.descent) {
    assert.ok(frame.before.vy>=0 && frame.before.stunMs===0 && frame.before.hitstopMs===0);
    assert.equal(frame.before.grounded,false);
    assert.ok(Number.isFinite(frame.dx));
  }
  for(const cast of active.acceptedSkills) {
    assert.ok(cast.cooldownBefore<=1e-6,'Skill accepted while cooling: '+JSON.stringify(cast));
    if(cast.channel==='up')assert.equal(cast.upReadyBefore,true,'Recovery spent an unavailable up special');
  }
  if(variant==='new') {
    assert.ok(active.firstLanding,'No real landing: '+JSON.stringify(active.final));
    assert.equal(active.final.fighter.stocks,3,'Avoidance spent a stock');
    assert.equal(active.final.fighter.deaths,0);
    assert.ok(active.firstLanding!.fighter.platformId,'Landing requires real support');
    const platform=captured.engine.platforms.find(p=>p.id===active.firstLanding!.fighter.platformId);
    assert.ok(platform);
    assert.ok(active.firstLanding!.fighter.x>=platform.x-14 && active.firstLanding!.fighter.x<=platform.x+platform.width+14);
  }
});

for(const c of cases.filter(c=>c.stage==='space'&&c.launch==='uppercut'&&c.location==='center'&&!c.skillsReady)) {
  test('vertical same-axis regression: '+c.id,()=>{
    const captured=launchCase(c), active=runLanding(c,'native',false,true,captured), neutral=runLanding(c,'neutral-descent',false,true,captured);
    const repeat=runLanding(c,'native',true,true,captured);
    const chase=runLanding(c,'native',false,true,captured,'jump');
    assert.ok(chase.jumped&&chase.aerialSwing,'The pursuer must actually jump and throw an aerial punch');
    assert.equal(active.launchStateHash,neutral.launchStateHash,'Counterfactual starts from identical post-hit state');
    assert.ok(active.firstDescent,'There must be a real controllable falling phase');
    assert.ok(active.firstLanding && neutral.firstLanding,'Measure actual landing, not a predicted target');
    if(variant==='new') {
      assert.ok(active.controllableDescentPath>=40,'Actual controllable descent movement: '+JSON.stringify(active));
      assert.ok(active.firstLanding!.axisDistance>=48,'Landed within the stationary uppercut column');
      assert.ok(Math.abs(active.firstLanding!.fighter.x-neutral.firstLanding!.fighter.x)>=32,'Movement must exceed neutral inertia');
      assert.equal(repeat.axisRehit,false,'Stationary player landed a real second uppercut: '+JSON.stringify(repeat.rehits));
      assert.equal(repeat.final.fighter.stocks,3);
      assert.ok(repeat.firstLanding&&repeat.rehits.length===0,'The defender must reach the platform without a second hit');
      assert.ok(chase.firstLanding&&chase.firstLanding.axisDistance>=48,'A jumping pursuer must not pull the defender back to its column');
      assert.equal(chase.rehits.length,0);assert.equal(chase.final.fighter.stocks,3);
    } else {
      assert.equal(repeat.axisRehit,true,'Expected historical exposure to a damaging second uppercut');
      assert.ok(active.controllableDescentPath<24,'Historical CPU already moved; report the observed baseline');
    }
  });
}
for(const c of cases.filter(c=>c.stage==='space'&&c.location==='center'&&c.seed===11&&c.launch==='uppercut'&&!c.skillsReady)) {
  if(variant==='new')for(const facing of [-1,1] as const)test('mirrored stationary and moving jump: '+c.id+' facing='+facing,()=>{
    const mirrored={...c,attackerFacing:facing},captured=launchCase(mirrored);
    const stationary=runLanding(mirrored,'native',false,true,captured,'jump');
    const moving=runLanding(mirrored,'native',false,true,captured,'track-jump');
    assert.ok(stationary.jumped&&stationary.aerialSwing&&stationary.firstLanding);
    assert.equal(stationary.swingTravel,0);assert.equal(stationary.rehits.length,0);
    assert.ok(stationary.firstLanding.signedAxisDistance*facing< -48,'Land behind the stationary pursuer');
    assert.ok(moving.jumped&&moving.aerialSwing&&moving.swingTravel*facing< -5,'Pursuer must actually move to intercept');
    const [hit]=moving.rehits;assert.ok(hit&&hit.after.damage>hit.damageBefore);
    assert.ok(['airPunch','uppercut'].includes(hit.attackerAction));
    assert.ok(hit.forward>=-18&&hit.forward<=42&&hit.vertical>=-65&&hit.vertical<=24);
  });
  if(variant==='new'&&c.form==='double_espresso')test('shadowed descent uses a ready dash only: '+c.id,()=>{
    const ready=runLanding({...c,skillsReady:true},'native',false,true,undefined,'shadow');
    const cooling=runLanding(c,'native',false,true,undefined,'shadow');
    assert.deepEqual(ready.acceptedSkills.map(s=>[s.channel,s.cooldownBefore]),[['down',0]]);
    assert.equal(cooling.acceptedSkills.length,0);
    assert.ok(ready.firstDescent&&ready.firstLanding&&cooling.firstLanding);
    assert.ok(Math.abs(ready.firstLanding.fighter.x-ready.firstDescent.x)>100);
    assert.ok(Math.abs(ready.firstLanding.fighter.x-cooling.firstLanding.fighter.x)>60);
    assert.equal(ready.firstLanding.fighter.stocks,3);
  });
  test('JSON snapshot replay through controllable descent: '+c.id,()=>{
    assert.equal(replayLanding(c).identical,true);
    const captured=launchCase(c), observed=runLanding(c,'native',false,true,captured), clean=runLanding(c,'native',false,false,captured);
    assert.equal(observed.final.stateHash,clean.final.stateHash,'Read-only observation changed the engine');
  });
}
test('historical identity is explicit rather than inferred from its filename',()=>{
  const source=readFileSync(new URL('./engine.ts',import.meta.url),'utf8');
  if(variant==='baseline')assert.doesNotMatch(source,/cpuLandingEvasion/,'Historical capture already includes the new mechanism');
});
