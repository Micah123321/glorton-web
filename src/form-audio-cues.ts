import type {FormId} from './game/forms';
import type {CharacterId, Effect, Fighter, FormEntity, SkillRuntime, SpecialField, SuperAttack} from './game/model';

type Channel = 'down' | 'ultimate';
type Phase = 'cast' | 'deploy' | 'ready' | 'release' | 'hit' | 'warning' | 'finish' | 'recall' | 'counter' | 'charge' | 'step1' | 'step2' | 'step3';
export interface SkillAudioCue {character:CharacterId; form:FormId; channel:Channel; phase:Phase; key:string; owner?:number}
export interface SkillAudioFrame {
  timeMs:number;
  fighters:readonly Pick<Fighter,'id'|'character'|'form'|'formState'|'action'|'fired'>[];
  effects:readonly Effect[];
  formEntities:readonly FormEntity[];
  specialFields?:readonly SpecialField[];
  superAttacks?:readonly SuperAttack[];
}

type Mark = (phase:Phase, id:string|number, age?:number) => void;
const steps = ['step1','step2','step3'] as const;

function runtime(s:SkillRuntime, mark:Mark) {
  const at = (phase:Phase) => mark(phase,s.castId,s.phaseElapsedMs);
  if(s.channel==='down' && s.phase==='windup') at('cast');
  if(s.phase==='stance') {
    if(s.skillId==='rocket_rider') at('charge');
    if(s.skillId==='shadow_ronin' || s.skillId==='scrap_fortress') at('ready');
  }
  if(s.skillId==='scrap_fortress' && s.phase==='grab') at('release');
  if(s.skillId==='scrap_fortress' && s.phase==='hold') at('hit');
  if(s.skillId==='double_espresso' && s.phase==='dash') at(s.channel==='down'?'release':steps[s.stage]);
  if(s.skillId==='magnetic_core' && s.phase==='dash') at('release');
}

function entity(e:FormEntity, mark:Mark) {
  if(e.phase==='spent') return;
  const at = (phase:Phase,id:string|number=e.castId,age=e.phaseMs) => mark(phase,id,age);
  switch(e.kind) {
    case 'seed': case 'guardSword': case 'garden': case 'mirror': case 'mech': at('deploy',e.castId,e.ageMs); break;
    case 'flower': if(e.phase==='ready') at('ready'); break;
    case 'mine': case 'turret': case 'iceZone': case 'beacon':
      if(e.phase==='flying') at('deploy');
      if(e.phase==='ready') at('ready');
      if(e.phase==='warning') at('warning');
      break;
    case 'blastPoint': case 'iceberg': if(e.phase==='warning') at('warning'); break;
    case 'stormCloud':
      if(e.phase==='active' && !e.stage) at('deploy');
      if(e.phase==='warning') at('warning',e.id+':'+e.stage);
      break;
    case 'rideRocket': if(e.phase==='active') at('release'); break;
    case 'waveSlash': at(e.b1VisualOnly?'step3':'counter',e.castId,e.ageMs); break;
    case 'flyingSword': at(e.final?'finish':'release',e.castId+':'+e.group,e.ageMs); break;
    case 'auroraRay':
      // One fan sweep and one main chord, even when a mirror adds a second main ray.
      if(e.b2Mode==='fan') at('release',e.castId,e.ageMs);
      if(e.b2Mode==='main' || e.b2Mode==='shatter') at('finish',e.castId,e.ageMs);
      if(e.b2Mode==='relay') at('release',e.id,e.ageMs);
      break;
  }
}

// Only tags emitted by the resolver. Per-frame trails, sword after-flashes and
// ray impact sprites intentionally have no entry; their real producers are above.
const impacts:Readonly<Partial<Record<string,readonly [Channel,Phase]>>> = {
  flower:['down','hit'], wing:['ultimate','hit'], center:['ultimate','finish'],
  mine:['down','finish'], push:['down','counter'], throw:['ultimate','finish'],
  return:['down','recall'], magnetBind:['down','release'], magnetBurst:['ultimate','finish'],
  beaconWarp:['down','recall'], rocketRecoil:['down','release'], rocketBlast:['ultimate','finish'],
  moonSlash0:['ultimate','step1'], moonSlash1:['ultimate','step2'],
  roninThrust:['down','release'], roninCounter:['down','counter'], turretOverheat:['down','finish'],
  mechShovel:['ultimate','hit'], mechHammer:['ultimate','finish'], iceDetonate:['down','finish'],
  iceShatter:['down','hit'], iceberg:['ultimate','release'],
  stormStrike0:['ultimate','hit'], stormStrike1:['ultimate','hit'], stormStrike2:['ultimate','finish'],
};

interface History {time:number; recent:Map<string,number>; classicCoffee:Set<number>}
const MAX_GAP=250, FRESH_MS=150, HISTORY_MS=10000, MAX_KEYS=512;
export class FormAudioObserver {
  private readonly scopes=new WeakMap<object,History>();
  collect(scope:object,frame:SkillAudioFrame):SkillAudioCue[] {
    const t=frame.timeMs;
    if(!Number.isFinite(t)) return [];
    let h=this.scopes.get(scope);
    if(h && t<=h.time) return []; // Cut-ins freeze the clock; rollback never rewinds the audio head.
    const silent=h?t-h.time>MAX_GAP:t>0;
    if(!h) {h={time:t,recent:new Map(),classicCoffee:new Set()};this.scopes.set(scope,h);}
    h.time=t;
    const seen=h.recent, result:SkillAudioCue[]=[], voices=new Set<string>();
    for(const [key,when] of seen) {if(t-when<=HISTORY_MS) break;seen.delete(key);}
    const marker=(character:CharacterId,form:FormId,channel:Channel,owner?:number):Mark=>(phase,id,age=0)=>{
      if(age>FRESH_MS || !phase) return;
      const voice=[owner??character,form,channel,phase].join(':'), key=voice+':'+id;
      if(seen.has(key)) return;
      seen.set(key,t);
      if(seen.size>MAX_KEYS) seen.delete(seen.keys().next().value!);
      if(!silent && !voices.has(voice)) {voices.add(voice);result.push({character,form,channel,owner,phase,key});}
    };
    const owners=new Map(frame.fighters.map(f=>[f.id,f]));
    const coffee=new Set<number>();
    for(const f of frame.fighters) {
      if(!f.form || f.form==='classic') {
        if(f.character==='coffee' && f.action==='downSpecial' && f.fired) {
          coffee.add(f.id);
          if(!h.classicCoffee.has(f.id)) marker(f.character,'classic','down',f.id)('release',t);
        }
      } else for(const s of [f.formState?.down,f.formState?.ultimate]) if(s) runtime(s,marker(f.character,s.skillId,s.channel,f.id));
    }
    h.classicCoffee=coffee;
    for(const e of frame.formEntities) {
      const f=owners.get(e.owner);if(f) entity(e,marker(f.character,e.form,e.meta.source==='ultimate'?'ultimate':'down',e.owner));
    }
    for(const e of frame.effects) {
      if(e.kind==='downCast' && e.character) marker(e.character,'classic','down',e.owner)('cast',e.id,e.ageMs);
      if(e.kind!=='formImpact' || !e.character || !e.form || !e.effectTag) continue;
      const tag=e.effectTag;
      // A point-blank collision can remove the rocket in the same tick it launched.
      if(tag==='rocketBlast' && e.owner!==undefined) {
        const s=owners.get(e.owner)?.formState?.ultimate;
        if(s?.skillId==='rocket_rider') marker(e.character,e.form,'ultimate',e.owner)('release',s.castId,e.ageMs);
      }
      const pair=impacts[tag] ?? (/^blast[0-9]+$/.test(tag)?['ultimate','hit'] as const:/^beaconPulse[0-9]+$/.test(tag)?['down','hit'] as const:undefined);
      if(pair) marker(e.character,e.form,pair[0],e.owner)(pair[1],e.id,e.ageMs);
    }
    for(const field of frame.specialFields??[]) {
      const f=owners.get(field.owner);if(f) marker(f.character,'classic','down',f.id)('deploy',field.id,field.ageMs);
    }
    for(const a of frame.superAttacks??[]) {
      // Classic attack objects already exist during the cut-in; age/waves signal actual execution.
      if(a.kind==='swordRain'?!(a.wavesEmitted??0):!a.ageMs && !a.exploded && a.kind!=='flame') continue;
      const down=a.kind==='swordRain' && !a.rainSuper;
      const phase=a.exploded || a.kind==='flame'?'finish':a.charging || a.kind==='void'?'charge':'release';
      const age=a.kind==='coffeeBomb' && !a.charging?0:a.ageMs;
      marker(a.character,'classic',down?'down':'ultimate',a.owner)(phase,a.id,age);
    }
    return result;
  }
}
