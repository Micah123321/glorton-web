import test from 'node:test';
import assert from 'node:assert/strict';
import {compositeScore,scoreBreakdown,rankedRules,isRankedRules,type BoardRules} from './leaderboard-rules';
const rules:BoardRules={opponents:1,stage:'rooftop',stocks:3,itemFrequency:3,starItems:false};
test('approved examples produce 2080, 2808 and 3432 points',()=>{assert.deepEqual([1,2,3].map(opponents=>compositeScore(20,240000,{...rules,opponents})),[2080,2808,3432]);});
test('zero kills never score and slower play never earns a survival bonus',()=>{assert.equal(compositeScore(0,1000,rules),0);assert.equal(compositeScore(20,400000,rules),2000);assert.equal(compositeScore(20,4000000,rules),2000);assert.ok(compositeScore(20,1,rules)<=2200);});
test('extra stocks normalize performance and three times the stock cannot triple score',()=>{assert.equal(compositeScore(20,240000,{...rules,stocks:1}),2600);assert.equal(compositeScore(60,720000,{...rules,stocks:9}),2080);assert.equal(compositeScore(660,7920000,{...rules,stocks:99}),2080);});
test('stage and initial rules remain unchanged when creating a ranked challenge',()=>{const custom={...rules,stage:'space' as const,itemFrequency:5,starItems:true};const normalized=rankedRules(custom);assert.equal(isRankedRules(normalized),true);assert.equal(isRankedRules(custom),false);assert.equal(normalized.stage,'space');assert.equal(custom.itemFrequency,5);assert.equal(custom.starItems,true);for(const stage of ['rooftop','mogadishu','b52','space'] as const)assert.equal(compositeScore(20,240000,{...rules,stage}),2080);});
test('invalid inputs fail before any score can be displayed or stored',()=>{for(const kills of [-1,NaN,Infinity,1.5,100001])assert.throws(()=>compositeScore(kills,1000,rules));for(const duration of [0,-1,Infinity,1.5,43200001])assert.throws(()=>scoreBreakdown(1,duration,rules));assert.throws(()=>compositeScore(20,1000,{...rules,stocks:0}));});
test('low-stock bonus is capped and cannot outweigh the reported harder challenge',()=>{
 const easy=scoreBreakdown(5,25000,{...rules,stocks:1});
 const hard=compositeScore(8,90000,{...rules,opponents:3,stocks:3});
 assert.equal(easy.stockMultiplier,1.25);assert.equal(easy.total,672);assert.equal(hard,1378);assert.ok(easy.total<hard);
 for(let stocks=1;stocks<=99;stocks++)assert.ok(scoreBreakdown(1,1000,{...rules,stocks}).stockMultiplier<=1.25);
});

