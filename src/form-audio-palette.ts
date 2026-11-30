import type {CharacterId} from './game/model';
import type {FormId} from './game/forms';
import type {SkillAudioCue} from './form-audio-cues';

interface Voiceprint {
 down:string;ultimate:string;impact:string;type:OscillatorType;
 from:number;to:number;rate:number;gain:number;rhythm:readonly number[];
}
export interface SkillAudioPart {
 file?:string;at:number;duration:number;rate:number;gain:number;
 from:number;to:number;type:OscillatorType;priority:number;
}
const voice=(down:string,ultimate:string,impact:string,type:OscillatorType,from:number,to:number,rate:number,gain:number,rhythm:readonly number[]):Voiceprint=>({down,ultimate,impact,type,from,to,rate,gain,rhythm});

// Each character owns its classic voice as well as its two form voices.
export const FORM_AUDIO_PALETTE:Record<CharacterId,Partial<Record<FormId,Voiceprint>>>={
 strawberry:{
  classic:voice('Kamehameha.mp3','Kamehameha.mp3','Slap.wav','sawtooth',740,240,1.1,.32,[1,1.25]),
  thorn_queen:voice('WaterSplash.mp3','Star.mp3','Slap.wav','triangle',510,170,.82,.34,[1,1.5,1.2]),
  aurora:voice('Star.mp3','Kamehameha.mp3','Electric.mp3','sine',1320,2640,1.38,.28,[1,1.5,2]),
 },
 peach:{
  classic:voice('PeachGun.mp3','PeachRocket.wav','Boom.mp3','square',190,68,1,.36,[1,.75]),
  demolition:voice('MineActivate.mp3','Boom2.mp3','Boom.mp3','triangle',140,38,.78,.39,[1,.6,.4]),
  rocket_rider:voice('PeachRocket.wav','JetEngine.mp3','Boom2.mp3','sawtooth',88,620,.92,.36,[1,1.65,2.6]),
 },
 trash:{
  classic:voice('HitGround.mp3','JetEngine.mp3','Punch1.wav','sawtooth',96,43,.88,.36,[1,.5]),
  scrap_fortress:voice('HitGround.mp3','Boom2.mp3','Punch2.wav','square',124,34,.68,.38,[1,2.1,.65]),
  recycler:voice('PeachGun.mp3','JetEngine.mp3','HitGround.mp3','square',172,58,.71,.34,[1,2.73,1.37]),
 },
 coffee:{
  classic:voice('Fart.wav','Boom2.mp3','Punch2.wav','triangle',260,78,1.15,.32,[1,1.33]),
  double_espresso:voice('JetEngine.mp3','Woosh.mp3','Slap.wav','triangle',390,1080,1.65,.3,[1,1.26,1.59]),
  cold_brew:voice('WaterSplash.mp3','Boom2.mp3','Punch2.wav','sine',1760,530,1.42,.29,[1,1.41,2.11]),
 },
 default:{
  classic:voice('Electric.mp3','Thunder.mp3','Punch1.wav','square',660,165,1.2,.3,[1,2]),
  magnetic_core:voice('Electric.mp3','Thunder.mp3','HitGround.mp3','sine',180,610,.7,.33,[1,.75,1.5]),
  storm_core:voice('Electric.mp3','Thunder.mp3','Electric.mp3','sine',440,1760,1.48,.3,[1,1.5,2]),
 },
 aubergine:{
  classic:voice('Woosh.mp3','Woosh.mp3','Slap.wav','sine',1050,290,1.4,.32,[1,.8]),
  sword_master:voice('Woosh.mp3','Star.mp3','Punch1.wav','triangle',1180,350,.8,.3,[1,1.25,1.5]),
  shadow_ronin:voice('Woosh.mp3','Woosh.mp3','Headshot.mp3','sawtooth',820,145,1.75,.33,[1,.78,.52]),
 },
};

const PHASES={
 cast:{pitch:1,duration:.16,level:.8},deploy:{pitch:.76,duration:.12,level:.65},
 ready:{pitch:1.6,duration:.09,level:.46},release:{pitch:1.22,duration:.23,level:1},
 hit:{pitch:.58,duration:.10,level:.8},warning:{pitch:1.9,duration:.12,level:.5},
 finish:{pitch:.42,duration:.3,level:1.12},recall:{pitch:1.36,duration:.13,level:.65},
 counter:{pitch:.82,duration:.19,level:1.05},charge:{pitch:.5,duration:.27,level:.56},
 step1:{pitch:.92,duration:.14,level:.82},step2:{pitch:1.27,duration:.18,level:.95},
 step3:{pitch:1.62,duration:.26,level:1.08},
} as const;

export function skillAudioParts(cue:SkillAudioCue):SkillAudioPart[]{
 const voice=FORM_AUDIO_PALETTE[cue.character]?.[cue.form]??FORM_AUDIO_PALETTE[cue.character]?.classic;
 if(!voice)return [];
 const phase=PHASES[cue.phase];if(!phase)return [];
 const ultimate=cue.channel==='ultimate',heavy=['release','finish','counter','step3'].includes(cue.phase);
 const pitch=phase.pitch*(ultimate?.8:1),duration=phase.duration*(ultimate?1.18:1);
 const impact=cue.phase==='hit'||cue.phase==='finish'||cue.phase==='counter';
 const charging=cue.phase==='charge'||cue.phase==='ready';
 let from=voice.from*pitch,to=voice.to*pitch;
 // Charge winds up; recall reverses direction. Rocket ignition follows the rising motor.
 if(charging){from=Math.min(from,to)*.55;to=Math.max(from*1.5,voice.from*pitch,voice.to*pitch);}
 if(cue.phase==='recall')[from,to]=[to,from];
 const file=impact?voice.impact:ultimate?voice.ultimate:voice.down;
 const core:SkillAudioPart={file,at:0,duration,rate:voice.rate*(ultimate?.87:1)*Math.sqrt(phase.pitch),gain:voice.gain*phase.level,from,to,type:voice.type,priority:heavy?3:2};
 // Routine hits stay compact; the identity tones carry Q/R and stage information.
 const count=cue.phase==='hit'?1:cue.phase==='step1'?1:cue.phase==='step2'?2:cue.phase==='step3'?3:ultimate||heavy?3:2;
 const parts=[core];
 for(let i=0;i<count;i++){
  const ratio=voice.rhythm[i%voice.rhythm.length],at=.018+i*(cue.form==='shadow_ronin'?.055:cue.form==='recycler'?.047:.036);
  parts.push({at,duration:Math.min(duration,cue.form==='cold_brew'?.045:.085+i*.012),rate:1,gain:(i===0?.075:.032)*phase.level,from:from*ratio,to:to*ratio,type:voice.type,priority:i===0?core.priority:0});
 }
 if(cue.form==='rocket_rider'&&(cue.phase==='release'||cue.phase==='finish')){
  parts[parts.length-1]={file:'Boom2.mp3',at:.085,duration:.17,rate:.86,gain:.2,from:150,to:36,type:'sawtooth',priority:0};
 }
 return parts;
}
