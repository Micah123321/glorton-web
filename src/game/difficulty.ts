// The numeric strength stays compatible with saved matches and the room protocol.
export const CPU_DIFFICULTIES = [
  {label:'简单', level:1, minLevel:1},
  {label:'普通', level:7, minLevel:6},
  {label:'困难', level:13, minLevel:11},
  {label:'噩梦', level:20, minLevel:16},
] as const;

export function cpuDifficulty(strength:number) {
  for(let i=CPU_DIFFICULTIES.length-1;i>0;i--)if(strength>=CPU_DIFFICULTIES[i].minLevel)return CPU_DIFFICULTIES[i];
  return CPU_DIFFICULTIES[0];
}

export function cpuDecisionMs(level:number, roll:number, enduranceLevel=1):number {
  // Late endurance keeps tightening the decision window without ever reaching zero.
  const late=Math.max(0,enduranceLevel-20);
  const pace=0.55+0.45/(1+late/12);
  return (40+620/(1+0.9*level)+165*roll/(1+0.24*level))*pace;
}
