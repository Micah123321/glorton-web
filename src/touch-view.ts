import './touch-controls.css';

const directions = [
  ['up', '向上 / 跳跃', '↑'],
  ['left', '向左移动', '←'],
  ['down', '向下 / 下蹲', '↓'],
  ['right', '向右移动', '→'],
] as const;

const attacks = [
  ['upSpecial', '上招', '上招'],
  ['special', '远程攻击', '远程'],
  ['punch', '普通攻击', '普攻'],
  ['superSpecial', '终极技', '终极技'],
  ['downSpecial', '下招', '下招'],
  ['shield', '护盾', '护盾'],
] as const;

type Key = (typeof directions)[number] | (typeof attacks)[number];

function button([action, label, face]: Key): string {
  return `<button type="button" data-touch-action="${action}" aria-label="${label}" aria-pressed="false">${face}</button>`;
}

export function touchControlsView(seat: number, label: string): string {
  const player = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<section class="touch-controls" aria-label="触屏手柄" data-touch-seat="${seat}">
    <header class="touch-hint"><b>${player}</b> 终极技一键释放 · 方向键选方向<span> · 横屏体验更好</span></header>
    <div class="touch-directions" role="group" aria-label="方向">${directions.map(button).join('')}</div>
    <div class="touch-attacks" role="group" aria-label="攻击与防御">${attacks.map(button).join('')}</div>
  </section>`;
}
