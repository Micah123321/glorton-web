import type { Action, CharacterId, Projectile, StageId } from './model';

export const KNOCKDOWN = {minMs:300,maxMs:1400,perDamageMs:10,attackReadyMs:100,attackInvulnerableMs:180} as const;
export const BOOM_TRIGGER_COOLDOWN_MS = 500;

export const MOVEMENT_SPEED_SCALE = 1.2;
export const DEFENSE = {drainPer25Ms:0.5,blockMs:100,releaseMs:100,breakMs:1300,dodgeInvulnerableMs:300,dodgeSpeedScale:1.25,wallBounce:0.5} as const;
export const HIT_REACTION = {softStartMs:450,softRangeMs:450,airDecay:0.992,diFraction:0.12,diMaxSpeed:2,creditGraceMs:3000} as const;
export const SUPER_TEMPO = {openingFraction:0.5,dealtRechargeMs:35,takenRechargeMs:15,chainWindowMs:2500,chainCinematicMs:100} as const;
export const shieldCost = (damage:number,power:number,superHit=false):number => superHit ? damage*1.5 : Math.max(6,damage*0.9+Math.max(0,power-3)*2);
export const hitstunDuration = (knockback:number):number => {
 const raw=knockback*knockback*5,{softStartMs,softRangeMs}=HIT_REACTION;
 return raw<=softStartMs?raw:softStartMs+softRangeMs*(1-Math.exp(-(raw-softStartMs)/softRangeMs));
};
export const UPPERCUT_JUMP_WINDOW_MS = 80;
export const AIR_DOWN_SPECIAL = {maxFallSpeed:1.2,strawberryReach:120} as const;
export const BASIC_ATTACK_SPEED_SCALE = 1.25;
export const actionSpeed = (action:Action):number => ['punch','runPunch','airPunch','uppercut'].includes(action) ? BASIC_ATTACK_SPEED_SCALE : 1;

// Original Projectile subclasses, in 25ms units. PeachPlayer's frame-15
// rocket socket is rotated 30 degrees from vertical and launches at speed 15.
export const PEACH_ROCKET_SOCKET={rightX:8.35,leftX:-16.3,y:-12.35} as const;

// Mobile zoning: modest direct damage, compact splash and a punishable recovery.
export const COFFEE_SPECIAL = {damage:12,power:3,speed:9,hitRadius:7,splashRadius:42,visualWidth:14,burstMs:360} as const;

// Keep instant beam zoning distinct from travelling projectiles.
export const STRAWBERRY_BEAM = {near:20,range:220,nearDamage:10,farDamage:6,nearPower:5,farPower:3} as const;
export const TRASH_SCATTER = {speed:15,vy:0,lifeMs:500,damage:6,power:3,gravity:.5,angle:45,maxHits:3} as const;
export const SWORD_RAIN={count:5,forward:120,height:160,spacing:28,superHeight:52,superSpacing:24,speed:18,durationMs:1500,intervalMs:750,superIntervalMs:500,firstDamage:28,followupDamage:12,power:3} as const;
export const PENCIL_FAN_MAX_HITS = SWORD_RAIN.count*Math.ceil(SWORD_RAIN.durationMs/SWORD_RAIN.intervalMs);

// Active frames are inclusive at 30 fps; bounds use relative fighter foot positions.
export const UPPER_ATTACKS = {
 strawberry:{firstFrame:3,lastFrame:13,frames:14,back:24,forward:65,above:70,below:70,damage:26,power:6,electricMs:0},
 default:{firstFrame:11,lastFrame:19,frames:19,back:24,forward:65,above:75,below:15,damage:26,power:5,electricMs:300},
} as const;

export const PROJECTILE_RULES: Record<Projectile['kind'], {speed:number;vy:number;lifeMs:number;damage:number;power:number;gravity:number;angle:number;electricMs?:number}> = {
 bullet: {speed:20,vy:0,lifeMs:3000,damage:10,power:3,gravity:0,angle:45},
 rocket: {speed:7.5,vy:-7.5*Math.sqrt(3),lifeMs:3000,damage:18,power:4.5,gravity:0.5,angle:45},
 energy: {speed:6.5,vy:0,lifeMs:2000,damage:7,power:2.5,gravity:0,angle:45,electricMs:100},
 poop: {speed:COFFEE_SPECIAL.speed,vy:0,lifeMs:3000,damage:COFFEE_SPECIAL.damage,power:COFFEE_SPECIAL.power,gravity:0,angle:45},
 pencil: {speed:7,vy:0,lifeMs:2500,damage:20,power:3.5,gravity:0,angle:50},
 garbage: {speed:8,vy:-2,lifeMs:650,damage:8,power:3,gravity:0.3,angle:45},
};
export const UPPER_MOTION: Record<CharacterId, {dampingUntil:number;damping:number;speed:number;liftUntil?:number}> = {
 strawberry:{dampingUntil:2,damping:0.5,speed:-8,liftUntil:10},
 peach:{dampingUntil:6,damping:0.5,speed:-7,liftUntil:13},
 trash:{dampingUntil:9,damping:0.5,speed:-6},
 coffee:{dampingUntil:2,damping:0.5,speed:-8},
 default:{dampingUntil:9,damping:0.5,speed:-6},
 aubergine:{dampingUntil:7,damping:0.2,speed:-9},
};
export const SPECIAL_SHOTS: Partial<Record<CharacterId, {frame:number;kind:Projectile['kind']}>> = {
 peach:{frame:5,kind:'bullet'}, trash:{frame:6,kind:'garbage'},
 coffee:{frame:9,kind:'poop'}, aubergine:{frame:9,kind:'pencil'}, default:{frame:9,kind:'energy'},
};

// Authored port skills; durations and cooldowns use simulation milliseconds.
export const DOWN_SPECIALS: Record<CharacterId, {name:string;description:string;cooldownMs:number;frames:number;windupMs:number;durationMs:number;radius:number;damage:number;power:number;color:number}> = {
 strawberry:{name:'荆棘绽放',description:'向两侧展开荆棘；空中优先落在脚下120px内的平台，无平台则原地绽放。',cooldownMs:6000,frames:24,windupMs:180,durationMs:520,radius:125,damage:24,power:6,color:0xe75272},
 peach:{name:'蜜桃爆弹',description:'放下一枚爆弹，敌人触碰立即爆炸，否则1.2秒后引爆，自身免伤。',cooldownMs:8000,frames:18,windupMs:180,durationMs:1550,radius:100,damage:30,power:8,color:0xffae72},
 trash:{name:'废铁旋涡',description:'在身体中心释放旋涡，0.5秒后可自由追击；吸引敌人后震开，举盾可抵挡。',cooldownMs:7000,frames:15,windupMs:180,durationMs:1000,radius:90,damage:14,power:5,color:0x83b8a0},
 coffee:{name:'浓缩冲刺',description:'向前高速突进，以热咖啡尾迹撞开敌人。',cooldownMs:6000,frames:21,windupMs:120,durationMs:300,radius:42,damage:30,power:7,color:0xe2aa58},
 default:{name:'过载电场',description:'展开持续1.5秒、逐渐扩张的电场，电击并短暂麻痹敌人。',cooldownMs:7000,frames:24,windupMs:180,durationMs:1500,radius:105,damage:20,power:4,color:0x69d9ff},
 aubergine:{name:'天降飞剑',description:'在1.5秒内向前方降下两轮分散剑雨；每目标首剑28、后续每剑12，强力击退。',cooldownMs:6000,frames:24,windupMs:200,durationMs:SWORD_RAIN.durationMs,radius:160,damage:SWORD_RAIN.firstDamage,power:SWORD_RAIN.power,color:0xc594ed},
};

// Base damage is multiplied by the existing victim combo / 2. Sword volleys
// share their first contact multiplier and advance each victim only once.
// Additional 15% over the previous balanced launch multiplier.
export const SUPER_KNOCKBACK_SCALE = 1.3225;
export const SUPER_SPECIALS: Record<CharacterId, {name:string;description:string;cooldownMs:number;damage:number;followupDamage?:number;power:number;windupMs:number;durationMs:number;range:number;radius:number;color:number}> = {
 strawberry:{name:'扫天激光',description:'用0.5秒扫过前上方九十度，射程320；基础伤害34.5，实体地形遮挡。',cooldownMs:14000,damage:34.5,power:4,windupMs:0,durationMs:500,range:320,radius:19,color:0xff6088},
 peach:{name:'巨型火箭',description:'直线无重力火箭，撞击爆炸；基础伤害40.25。',cooldownMs:16000,damage:40.25,power:4.5,windupMs:0,durationMs:2400,range:1500,radius:24,color:0xffae72},
 default:{name:'雷霆突进',description:'向前突进420，撞敌触发电爆；基础伤害34.5，每目标一次。',cooldownMs:15000,damage:34.5,power:4,windupMs:0,durationMs:300,range:420,radius:24,color:0x69d9ff},
 trash:{name:'虚空烈焰',description:'锚定虚空一秒后向前喷火；基础伤害34.5，实体地形遮挡。',cooldownMs:16000,damage:34.5,power:4,windupMs:1000,durationMs:450,range:260,radius:85,color:0xff924f},
 coffee:{name:'咖啡空袭',description:'升空约100后斜向下投弹；基础伤害40.25，爆炸半径110。',cooldownMs:15000,damage:40.25,power:4.5,windupMs:250,durationMs:2400,range:1400,radius:18,color:0xc98a51},
 aubergine:{name:'万剑横扫',description:'在1.5秒内沿水平方向发射三轮五行飞剑；每目标首剑41.4、后续每剑16.1。',cooldownMs:14000,damage:41.4,followupDamage:16.1,power:4,windupMs:0,durationMs:SWORD_RAIN.durationMs,range:1080,radius:5,color:0xc594ed},
};

// ItemGen chooses one of SpawnH1..4. Shape 843 spans x=0..111; sprite 844
// scales it by 4.639190673828125, while Mogadishu's sprite 851 is unscaled.
// Placements and matrices: assets-inventory.json, original SWF exports 864/852/846/871.
const SPAWN_MARKER_WIDTH = 111 * 4.639190673828125;
export const ITEM_SPAWNS: Record<StageId, readonly {x:number;y:number;width:number}[]> = {
 rooftop:[
  {x:358.25,y:253.05,width:SPAWN_MARKER_WIDTH},
  {x:215.2,y:253.05,width:SPAWN_MARKER_WIDTH * 0.180694580078125},
  {x:923.85,y:253.05,width:SPAWN_MARKER_WIDTH * 0.0721435546875},
  {x:353.7,y:153,width:SPAWN_MARKER_WIDTH * 0.90435791015625},
 ],
 mogadishu:[
  {x:-127.9,y:90.75,width:111 * 2.5422821044921875},
  {x:463.5,y:111.1,width:111 * 1.4074249267578125},
  {x:1064.15,y:173.15,width:111 * 2.5422821044921875},
  {x:467.4,y:-47.55,width:111 * 1.3084869384765625},
 ],
 b52:[348.25,453.2,558.15,663.1].map(x=>({x,y:11.75,width:SPAWN_MARKER_WIDTH * 0.203826904296875})),
 space:[
  {x:-225.55,y:156.55,width:SPAWN_MARKER_WIDTH * 0.953399658203125},
  {x:462.25,y:340.7,width:SPAWN_MARKER_WIDTH * 0.412017822265625},
  {x:-602.25,y:273.15,width:SPAWN_MARKER_WIDTH * 0.32659912109375},
  {x:-373.55,y:-224.7,width:SPAWN_MARKER_WIDTH * 0.23883056640625},
 ],
};
