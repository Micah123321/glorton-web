import type {CharacterId, Fighter} from './model';
import {DOWN_SPECIALS,SUPER_SPECIALS} from './combat-rules';

export type FormId='classic'|'thorn_queen'|'aurora'|'demolition'|'rocket_rider'|'scrap_fortress'|'recycler'|'double_espresso'|'cold_brew'|'magnetic_core'|'storm_core'|'sword_master'|'shadow_ronin';
export interface FormDefinition {character:CharacterId;id:FormId;name:string;playstyle:string;downName:string;ultimateName:string;downCooldownMs:number;ultimateCooldownMs:number;downHint:string;ultimateHint:string;weakness:string;availability:'enabled'|'planned';color:number;}
const newForms:FormDefinition[]=[
 {character:'strawberry',id:'thorn_queen',name:'荆棘女王',playstyle:'预设陷阱 / 限制落点',downName:'寄生种子',ultimateName:'蔷薇囚庭',downCooldownMs:6000,ultimateCooldownMs:16000,downHint:'储存2次，独立冷却6秒；最多3株，命中禁锢',ultimateHint:'空中地面均可展开，全域开花，无视墙体',weakness:'花可拆除，空中可绕行',availability:'enabled',color:0xd54069},
 {character:'peach',id:'demolition',name:'爆破工兵',playstyle:'遥控爆破 / 平台封锁',downName:'遥控桃雷',ultimateName:'连环拆楼',downCooldownMs:8000,ultimateCooldownMs:16000,downHint:'再按下招引爆',ultimateHint:'连续三段爆炸，末爆更强；空中可放，无视墙体',weakness:'桃雷可拆，提前引爆会落空',availability:'enabled',color:0xe8a936},
 {character:'trash',id:'scrap_fortress',name:'废铁堡垒',playstyle:'正面架盾 / 蓄势反击',downName:'桶盖架盾',ultimateName:'压缩机处刑',downCooldownMs:7000,ultimateCooldownMs:17000,downHint:'霸体架盾吸伤，再按反击；吸收满后自动反击',ultimateHint:'霸体吸近前方敌人，正面150距离抓取处刑',weakness:'霸体仍受伤，抓空有收招',availability:'enabled',color:0x92a99a},
 {character:'coffee',id:'double_espresso',name:'双倍浓缩',playstyle:'高速切入 / 残影回撤',downName:'瞬步回杯',ultimateName:'三段提神',downCooldownMs:7000,ultimateCooldownMs:16000,downHint:'短冲留影，3.2秒内再按回位；受控时也可返回，实体墙阻挡',ultimateHint:'最多三段，突进中防打断；在时限内再按终极续段',weakness:'返回点可守，续段超时失效',availability:'enabled',color:0xd3a047},
 {character:'default',id:'magnetic_core',name:'磁极核心',playstyle:'磁锁控制 / 冲撞击退',downName:'磁力束缚',ultimateName:'磁极冲撞',downCooldownMs:7000,ultimateCooldownMs:17000,downHint:'束缚前方250距离内的敌人1.4秒',ultimateHint:'向前冲撞，终点爆发向外击退',weakness:'绕到背后躲磁锁，冲撞遇墙截停',availability:'enabled',color:0x5badd4},
 {character:'aubergine',id:'sword_master',name:'御剑宗师',playstyle:'有限护剑 / 攻守取舍',downName:'回旋护剑',ultimateName:'剑阵归宗',downCooldownMs:7000,ultimateCooldownMs:17000,downHint:'双剑环绕6秒，自动斩落飞弹；普攻或再按下招逐剑射出',ultimateHint:'六剑护身6秒，普攻逐柄放剑，再按终极成对放剑',weakness:'近战与光束可穿过护剑',availability:'enabled',color:0xb79bdf},
];
type BatchRow=[CharacterId,FormId,string,string,string,string,number,number,string,string,string,number];
const batchB:BatchRow[]=[
 ['strawberry','aurora','极光草莓','镜前折光 / 七彩扫射','折光花镜','七瓣虹光',7000,16000,'激光过镜自动折射，再按下招消耗镜面轰击','六束扇扫后汇成穿墙主虹光，镜面保留并折射主虹光','拆掉棱镜，或绕到她背后',0x60dbcf],
 ['peach','rocket_rider','火箭骑手','反冲起跳 / 骑乘突袭','反冲跳弹','骑乘流星',6000,17000,'脚下爆弹，向后反冲；每次离地仅提升一次','按住终极选择仰角，松手沿抛物线骑乘发射','不能掉头，侧跳或举盾避开正面',0xfa8951],
 ['trash','recycler','回收工程师','炮台支援 / 双线夹击','废品炮台','巨型回收机',8000,17000,'炮台自动左右索敌，再按下招扇射拆解','机甲沿途反复推击敌人，再按终极提前落锤','炮台、机甲都可被拆；本体没有桶盖',0xe5ae43],
 ['coffee','cold_brew','冰萃调酒师','冰面减速 / 碎冰禁锢','冰萃浪涌','冰山摇摇杯',6500,16000,'挂霜后以普攻或咖啡弹命中两次，或再按下招引爆冰面','冻住敌人时在其脚下升起冰山，否则打向前方','跳过冰面近身，留意中央预警',0x80d7ed],
 ['default','storm_core','雷暴球核','信标换位 / 追踪落雷','闪电信标','巡游雷云',7000,17000,'下招遥控，方向键移动；再按放置，第三次传送','雷云只在附近预警并落雷，终结雷与已放置信标同步','拆掉信标，等雷圈锁定再横移',0x78b9ff],
 ['aubergine','shadow_ronin','影刃浪客','正面居合 / 三段突斩','居合·一闪','月下三斩',6500,16000,'架势持续0.9秒，挡近战与普通飞弹；再按向前斩出300距离','每刀后重新获得1.8秒续斩时间；前两刀击退，第三刀终结连闪','光束、爆炸和抓取克制居合；绕开突刺路线，小心后两刀',0xbf96ef],
];
for(const [character,id,name,playstyle,downName,ultimateName,downCooldownMs,ultimateCooldownMs,downHint,ultimateHint,weakness,color] of batchB)newForms.push({character,id,name,playstyle,downName,ultimateName,downCooldownMs,ultimateCooldownMs,downHint,ultimateHint,weakness,color,availability:'enabled'});
export const FORMS:readonly FormDefinition[]=(Object.keys(DOWN_SPECIALS) as CharacterId[]).flatMap(character=>{const down=DOWN_SPECIALS[character],ultimate=SUPER_SPECIALS[character];return [{character,id:'classic' as const,name:'经典形态',playstyle:'原版招式 / 经典打法',downName:down.name,ultimateName:ultimate.name,downCooldownMs:down.cooldownMs,ultimateCooldownMs:ultimate.cooldownMs,downHint:'点按下招释放',ultimateHint:'点按终极释放',weakness:'保留角色原有招式与判定',availability:'enabled' as const,color:down.color},...newForms.filter(x=>x.character===character)];});
export function formsFor(character:CharacterId,includePlanned=false):FormDefinition[]{return FORMS.filter(f=>f.character===character&&(includePlanned||f.availability==='enabled'));}
export function isEnabledForm(character:CharacterId,value:unknown):value is FormId{return typeof value==='string'&&FORMS.some(f=>f.character===character&&f.id===value&&f.availability==='enabled');}
export function normalizeForm(character:CharacterId,value:unknown):FormId{return isEnabledForm(character,value)?value:'classic';}
export function getForm(character:CharacterId,value?:unknown):FormDefinition{return FORMS.find(f=>f.character===character&&f.id===normalizeForm(character,value))!;}
export function fighterForm(fighter:Pick<Fighter,'character'>&{form?:FormId}):FormDefinition{return getForm(fighter.character,fighter.form);}
