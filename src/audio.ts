import type {CharacterId,CombatEvent,Effect,Fighter} from './game/model';
import type {FormId} from './game/forms';
import type {SkillAudioCue} from './form-audio-cues';
import {skillAudioParts,type SkillAudioPart} from './form-audio-palette';
import {SUPER_CINEMATIC_MS} from './game/super-cues';
type Track='menu'|'battle'|'rooftop'|'mogadishu'|'b52'|'space';
interface Asset {file:string;rate:number;samples:number;seekSamples:number;}
interface Voice {source:AudioBufferSourceNode|OscillatorNode;gain:GainNode;priority:number;superCast?:boolean;}
const FILES={menu:'MenuMusic.mp3',battle:'Rooftop.mp3',gun:'PeachGun.mp3',beam:'Kamehameha.mp3',woosh:'Woosh.mp3',hit:'Punch1.wav',hit2:'Punch2.wav',slap:'Slap.wav',boom:'Boom.mp3',boom2:'Boom2.mp3',thrown:'ThrownReal.mp3',ground:'HitGround.mp3',thunder:'Thunder.mp3',headshot:'Headshot.mp3',rooftop:'Rooftop.mp3',mogadishu:'Mogadishu.mp3',b52:'B52.mp3',space:'Space.mp3',rocket:'PeachRocket.wav',electric:'Electric.mp3',fart:'Fart.wav',fart2:'Fart2.mp3',mine:'MineActivate.mp3',star:'Star.mp3',jet:'JetEngine.mp3',helicopter:'Helicopter.mp3',splash:'WaterSplash.mp3'} as const;
const SUPER_DURATION=SUPER_CINEMATIC_MS/1000;
const FORM_SOUNDS:Partial<Record<FormId,{file:string;rate:number;gain:number;from:number;to:number;type:OscillatorType}>>={
 thorn_queen:{file:FILES.splash,rate:.8,gain:.7,from:440,to:180,type:'triangle'},
 demolition:{file:FILES.mine,rate:.8,gain:.85,from:190,to:65,type:'square'},
 scrap_fortress:{file:FILES.ground,rate:.7,gain:.85,from:120,to:40,type:'sawtooth'},
 double_espresso:{file:FILES.jet,rate:1.6,gain:.65,from:350,to:1000,type:'triangle'},
 magnetic_core:{file:FILES.electric,rate:.7,gain:.75,from:180,to:620,type:'sine'},
 sword_master:{file:FILES.woosh,rate:.8,gain:.8,from:1100,to:330,type:'sine'},
 aurora:{file:FILES.star,rate:1.6,gain:.46,from:1320,to:2640,type:'sine'},
 rocket_rider:{file:FILES.jet,rate:.72,gain:.65,from:65,to:720,type:'sawtooth'},
 recycler:{file:FILES.gun,rate:.6,gain:.65,from:172,to:58,type:'square'},
 cold_brew:{file:FILES.splash,rate:1.6,gain:.5,from:1760,to:530,type:'triangle'},
 storm_core:{file:FILES.electric,rate:1.8,gain:.55,from:440,to:1760,type:'square'},
 shadow_ronin:{file:FILES.headshot,rate:1.7,gain:.6,from:820,to:145,type:'sine'}
};
const SUPER_SOUNDS:Record<CharacterId,{file:string;rate:number;gain:number;from:number;to:number;type:OscillatorType}>={
 strawberry:{file:FILES.beam,rate:1.15,gain:.8,from:900,to:220,type:'sawtooth'},
 peach:{file:FILES.rocket,rate:1,gain:.9,from:180,to:55,type:'square'},
 trash:{file:FILES.jet,rate:1.3,gain:.7,from:70,to:310,type:'sawtooth'},
 coffee:{file:FILES.boom2,rate:.85,gain:.85,from:120,to:35,type:'triangle'},
 default:{file:FILES.thunder,rate:1.2,gain:.75,from:660,to:110,type:'square'},
 aubergine:{file:FILES.woosh,rate:1.4,gain:.8,from:1400,to:400,type:'sine'},
};
export class AudioBus {
 private context:AudioContext|null=null;
 private master:GainNode|null=null;
 private effectsGain:GainNode|null=null;
 private musicGain:GainNode|null=null;
 private analyser:AnalyserNode|null=null;
 private buffers=new Map<string,AudioBuffer>();
 private voices=new Set<Voice>();
 private music:AudioBufferSourceNode|null=null;
 private ambience:AudioBufferSourceNode|null=null;
 private ambienceGain:GainNode|null=null;
 private loading:Promise<void>|null=null;
 private metadata=new Map<string,Asset>();
 private track:Track='menu';
 private musicStarted=0;
 private musicOffset=0;
 private paused=false;
 private hitIndex=0;
 private played=0;
 private superPlayed=0;
 private skillPlayed=0;
 private skillSuppressed=0;
 private readonly skillCueHistory=new Set<string>();
 private readonly skillRateLimits=new Map<string,{at:number;count:number}>();
 private readonly recentSkills:(SkillAudioCue&{at:number;voices:number})[]=[];
 private readonly superCueHistory=new WeakMap<object,Set<string>>();
 private lastSuper:{character:CharacterId;durationMs:number;file:string}|null=null;
 private failed:string[]=[];
 public muted=false;
 public volume=.55;
 public musicVolume=.28;
 async unlock(){
  try{
   if(!this.context){const ctx=this.context=new AudioContext();this.master=ctx.createGain();this.effectsGain=ctx.createGain();this.musicGain=ctx.createGain();this.analyser=ctx.createAnalyser();this.analyser.fftSize=512;this.effectsGain.connect(this.master);this.musicGain.connect(this.master);this.master.connect(this.analyser);this.analyser.connect(ctx.destination);ctx.onstatechange=()=>{if(ctx.state==='running')this.startMusic();};}
   if(this.context.state==='suspended')await this.context.resume();
   this.sync();
   if(!this.loading)this.loading=this.load();
   await this.loading;this.startMusic();
  }catch(error){this.failed.push(String(error));}
 }
 private async load(){
  const ctx=this.context!;
  try{const response=await fetch('/audio/manifest.json');if(!response.ok)throw Error('audio manifest '+response.status);const manifest=await response.json();for(const record of manifest.records)if(record.file)this.metadata.set(record.file,record);}catch(error){this.failed.push(String(error));}
  await Promise.all([...new Set(Object.values(FILES))].map(async file=>{try{const response=await fetch('/audio/'+file);if(!response.ok)throw Error(file+': '+response.status);const buffer=await ctx.decodeAudioData(await response.arrayBuffer());this.buffers.set(file,buffer);}catch(error){this.failed.push(String(error));}}));
 }
 set(volume:number,muted:boolean,musicVolume=this.musicVolume){this.volume=Math.max(0,Math.min(1,volume));this.muted=muted;if(muted)this.stopEffects();this.musicVolume=Math.max(0,Math.min(1,musicVolume));this.sync();}
 private sync(){const ctx=this.context;if(!ctx)return;this.master?.gain.setTargetAtTime(this.muted?0:1,ctx.currentTime,.025);this.effectsGain?.gain.setTargetAtTime(this.volume,ctx.currentTime,.025);this.musicGain?.gain.setTargetAtTime(this.musicVolume,ctx.currentTime,.06);}
 setScene(scene:Track){if(scene!==this.track){this.stopMusic(false);this.track=scene;this.musicOffset=0;this.stopEffects();this.skillCueHistory.clear();}this.paused=false;this.startMusic();}
 setPaused(value:boolean){if(value===this.paused)return;this.paused=value;if(value){this.stopMusic(true);this.stopEffects();}else this.startMusic();}
 private bounds(file:string,buffer:AudioBuffer){const meta=this.metadata.get(file);const lead=meta?Math.max(0,meta.seekSamples/meta.rate):0;const duration=meta?meta.samples/meta.rate:buffer.duration;return {start:Math.min(lead,Math.max(0,buffer.duration-.01)),duration:Math.min(duration,Math.max(.01,buffer.duration-lead))};}
 private startMusic(){const ctx=this.context;if(!ctx||!this.musicGain||this.music||this.paused||ctx.state!=='running')return;const file=FILES[this.track],buffer=this.buffers.get(file);if(!buffer)return;const {start,duration}=this.bounds(file,buffer);this.musicOffset%=duration;const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;source.loopStart=start;source.loopEnd=start+duration;source.connect(this.musicGain);source.start(0,start+this.musicOffset);this.musicStarted=ctx.currentTime;this.music=source;this.startAmbience();}
 private startAmbience(){const ctx=this.context,file=this.track==='rooftop'||this.track==='battle'?FILES.helicopter:this.track==='b52'?FILES.jet:null;const buffer=file&&this.buffers.get(file);if(!ctx||!buffer||!file||!this.effectsGain||this.ambience)return;const source=ctx.createBufferSource(),gain=ctx.createGain(),bounds=this.bounds(file,buffer);source.buffer=buffer;source.loop=true;source.loopStart=bounds.start;source.loopEnd=bounds.start+bounds.duration;gain.gain.value=.18;source.connect(gain);gain.connect(this.effectsGain);source.start(0,bounds.start);this.ambience=source;this.ambienceGain=gain;}
 private stopAmbience(){if(this.ambience){this.ambience.stop();this.ambience.disconnect();this.ambience=null;}this.ambienceGain?.disconnect();this.ambienceGain=null;}
 private stopMusic(preserve:boolean){this.stopAmbience();if(!this.music)return;if(preserve&&this.context)this.musicOffset+=this.context.currentTime-this.musicStarted;const source=this.music;this.music=null;source.stop();source.disconnect();}
 private releaseVoice(voice:Voice,stop=false){
  this.voices.delete(voice);voice.source.onended=null;
  if(stop)voice.source.stop();voice.source.disconnect();voice.gain.disconnect();
 }
 private reserveVoice(priority:number){
  if(this.voices.size<16)return true;
  let victim:Voice|undefined;
  for(const voice of this.voices)if(!victim||voice.priority<victim.priority)victim=voice;
  if(!victim||victim.priority>priority)return false;
  this.releaseVoice(victim,true);return true;
 }
 private trackVoice(source:Voice['source'],gain:GainNode,priority:number,superCast=false){
  const voice:Voice={source,gain,priority,superCast};this.voices.add(voice);
  source.onended=()=>this.releaseVoice(voice);
 }
 private stopEffects(){for(const voice of this.voices)this.releaseVoice(voice,true);this.skillRateLimits.clear();}
 private sample(file:string,gainValue=1){const ctx=this.context,buffer=this.buffers.get(file);if(!ctx||!buffer||!this.effectsGain||this.muted||this.paused||ctx.state!=='running')return false;
  if(!this.reserveVoice(1))return true;
  const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=gainValue;source.connect(gain);gain.connect(this.effectsGain);this.trackVoice(source,gain,1);const {start,duration}=this.bounds(file,buffer);source.start(0,start,duration);this.played++;return true;
 }
 playSkillCues(cues:readonly SkillAudioCue[]){
  for(const cue of cues){
   const key=JSON.stringify([cue.owner,cue.character,cue.form,cue.channel,cue.phase,cue.key]);
   if(this.skillCueHistory.has(key)){this.skillSuppressed++;continue;}
   this.skillCueHistory.add(key);
   if(this.skillCueHistory.size>1024)this.skillCueHistory.delete(this.skillCueHistory.values().next().value!);
   const ctx=this.context;if(!ctx||!this.effectsGain||this.muted||this.paused||ctx.state!=='running')continue;
   // Two simultaneous mirror-match impacts remain audible; frame-by-frame contacts do not stack.
   const interval=cue.phase==='hit'?.095:cue.phase==='charge'?.16:cue.phase==='warning'?.18:cue.phase==='ready'?.12:0;
   if(interval){
    const family=JSON.stringify([cue.owner,cue.character,cue.form,cue.channel,cue.phase]),previous=this.skillRateLimits.get(family);
    const limit=cue.owner===undefined?2:1;
    if(previous&&ctx.currentTime-previous.at<interval){if(previous.count>=limit){this.skillSuppressed++;continue;}previous.count++;}
    else this.skillRateLimits.set(family,{at:ctx.currentTime,count:1});
   }
   let voices=0;for(const part of skillAudioParts(cue))if(this.playSkillPart(part))voices++;
   if(voices){this.skillPlayed++;this.recentSkills.push({...cue,at:ctx.currentTime,voices});if(this.recentSkills.length>8)this.recentSkills.shift();}
  }
 }
 private playSkillPart(part:SkillAudioPart){
  const ctx=this.context;if(!ctx||!this.effectsGain||!this.reserveVoice(part.priority))return false;
  const buffer=part.file?this.buffers.get(part.file):undefined,bounds=buffer&&part.file?this.bounds(part.file,buffer):undefined;
  const available=buffer&&bounds?Math.min(bounds.duration,buffer.duration-bounds.start)/part.rate:0;
  const sampled=available>=.018;
  const source=sampled?ctx.createBufferSource():ctx.createOscillator(),gain=ctx.createGain();
  const start=ctx.currentTime+part.at,duration=sampled?Math.min(part.duration,available):part.duration,end=start+duration;
  if(sampled){const sample=source as AudioBufferSourceNode;sample.buffer=buffer!;sample.playbackRate.setValueAtTime(part.rate,start);}
  else {const osc=source as OscillatorNode;osc.type=part.type;osc.frequency.setValueAtTime(part.from,start);osc.frequency.exponentialRampToValueAtTime(part.to,end);}
  const level=sampled?part.gain:Math.min(part.gain,.12);
  gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(level,start+.003);
  gain.gain.setValueAtTime(level,start+duration*.5);gain.gain.linearRampToValueAtTime(0,end);
  source.connect(gain);gain.connect(this.effectsGain);this.trackVoice(source,gain,part.priority);
  // Future starts belong to the same voice pool, so canceling effects also cancels every delayed part.
  if(sampled)(source as AudioBufferSourceNode).start(start,bounds!.start,duration*part.rate);else source.start(start);
  source.stop(end);this.played++;return true;
 }
 playSuperCues(scope:object,effects:readonly Effect[]){
  let seen=this.superCueHistory.get(scope);if(!seen){seen=new Set();this.superCueHistory.set(scope,seen);}
  for(const effect of effects){if(effect.kind!=='superCast'||!effect.character)continue;
   const key=effect.owner+':'+effect.castAtMs+':'+effect.character;if(seen.has(key))continue;
   seen.add(key);if(seen.size>256)seen.delete(seen.values().next().value!);
   const fighter=(scope as {fighters?:readonly Fighter[]}).fighters?.find(f=>f.id===effect.owner);
   this.playSuper(effect.character,effect.lifeMs/1000,fighter?.form);
  }
 }
 private playSuper(character:CharacterId='default',duration=SUPER_DURATION,form?:FormId){
  const ctx=this.context;if(!ctx||!this.effectsGain||this.muted||this.paused||ctx.state!=='running')return;
  const sound=(form&&FORM_SOUNDS[form])||SUPER_SOUNDS[character],buffer=this.buffers.get(sound.file);
  const bounds=buffer?this.bounds(sound.file,buffer):null;
  // Match the full or abbreviated cut-in without extending its release cue.
  const sampled=!!buffer&&!!bounds&&Math.min(bounds.duration,buffer.duration-bounds.start)>=duration*sound.rate;
  if(!this.reserveVoice(3))return;
  const source=sampled?ctx.createBufferSource():ctx.createOscillator(),gain=ctx.createGain();
  const now=ctx.currentTime,end=now+duration,level=sampled?sound.gain:.12;
  if(sampled){const sample=source as AudioBufferSourceNode;sample.buffer=buffer!;sample.playbackRate.setValueAtTime(sound.rate,now);}
  else {const osc=source as OscillatorNode;osc.type=sound.type;osc.frequency.setValueAtTime(sound.from,now);osc.frequency.exponentialRampToValueAtTime(sound.to,end);}
  gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(level,now+.006);gain.gain.setValueAtTime(level,end-.012);gain.gain.linearRampToValueAtTime(0,end);
  source.connect(gain);gain.connect(this.effectsGain);
  this.trackVoice(source,gain,3,true);
  if(sampled)(source as AudioBufferSourceNode).start(now,bounds!.start);else source.start(now);
  source.stop(end);this.played++;this.superPlayed++;
  this.lastSuper={character,durationMs:duration*1000,file:sampled?sound.file:'synth:'+character};
 }
 play(event:CombatEvent['kind']|'ui'|'superCast',character?:CharacterId,action?:string){
  if(event==='superCast'){this.playSuper(character);return;}
  if(event==='pickup'&&this.sample(action==='star'?FILES.star:FILES.mine,.7))return;
  if(event==='throw'&&this.sample(FILES.woosh,.4))return;
  if(event==='hit') {const file=[FILES.hit,FILES.hit2,FILES.slap][this.hitIndex++%3];if(this.sample(file,.85))return;}
  if(event==='shoot'){if(this.sample(character==='strawberry'?FILES.beam:character==='default'?FILES.electric:character==='coffee'?FILES.fart:character==='peach'?(action==='upSpecial'?FILES.rocket:FILES.gun):FILES.woosh,.8))return;}
  const file=event==='explosion'?FILES.boom:event==='death'?FILES.thrown:event==='punch'||event==='jump'?FILES.woosh:event==='win'?FILES.thunder:null;
  if(file&&this.sample(file,event==='punch'?.2:event==='win'?.45:.65))return;
  this.tone(event);
 }
 private tone(event:string){const ctx=this.context;if(!ctx||!this.effectsGain||this.muted||this.paused||ctx.state!=='running')return;if(!this.reserveVoice(1))return;const sounds:Record<string,[number,number,number,OscillatorType]>={ui:[580,860,.055,'sine'],jump:[220,660,.12,'sine'],punch:[180,55,.09,'triangle'],hit:[130,35,.12,'sawtooth'],shoot:[840,160,.085,'square'],explosion:[95,20,.32,'sawtooth'],death:[420,65,.5,'triangle'],shield:[680,320,.15,'sine'],win:[520,1040,.5,'triangle']};const [from,to,duration,type]=sounds[event]??sounds.ui;const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type=type;osc.frequency.setValueAtTime(from,ctx.currentTime);osc.frequency.exponentialRampToValueAtTime(to,ctx.currentTime+duration);gain.gain.setValueAtTime(.10,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+duration);osc.connect(gain);gain.connect(this.effectsGain);this.trackVoice(osc,gain,1);osc.start();osc.stop(ctx.currentTime+duration);this.played++;}
 diagnostics(){let peak=0;if(this.analyser){const data=new Float32Array(this.analyser.fftSize);this.analyser.getFloatTimeDomainData(data);peak=Math.max(...data.map(Math.abs));}return {state:this.context?.state??'locked',track:this.track,musicPlaying:!!this.music,ambiencePlaying:!!this.ambience,paused:this.paused,muted:this.muted,volume:this.volume,musicVolume:this.musicVolume,decoded:this.buffers.size,activeEffects:this.voices.size,played:this.played,superPlayed:this.superPlayed,skillPlayed:this.skillPlayed,skillSuppressed:this.skillSuppressed,lastSkill:this.recentSkills.length?{...this.recentSkills[this.recentSkills.length-1]}:null,recentSkills:this.recentSkills.map(cue=>({...cue})),lastSuper:this.lastSuper?{...this.lastSuper}:null,peak,errors:[...this.failed],musicPosition:this.musicOffset+(this.music&&this.context?this.context.currentTime-this.musicStarted:0)};}
}
