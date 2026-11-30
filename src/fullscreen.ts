export class GameFullscreen {
 private expanded=false;
 constructor(private root:HTMLElement,private changed:()=>void){}
 get active(){return this.expanded;}
 sync(){
  this.root.classList.toggle('game-fullscreen',this.active);
  const mode=this.active?'fullscreen':this.root.classList.contains('game-large')?'large':'default';
  const label=mode==='fullscreen'?'全屏':mode==='large'?'大屏':'默认',next=mode==='default'?'大屏':mode==='large'?'全屏':'默认';
  document.querySelectorAll<HTMLButtonElement>('[data-action=fullscreen]').forEach(button=>{button.textContent=label;button.dataset.displayMode=mode;button.setAttribute('aria-label','当前'+label+'，切换到'+next);button.setAttribute('aria-pressed',String(mode!=='default'));button.title='当前'+label+'，点击切换到'+next+(this.active?'（Esc退出全屏）':'');});
  this.changed();
 }
 set(active:boolean){this.expanded=active;this.sync();}
 toggle(){this.set(!this.active);}
 leave(){if(this.active)this.set(false);}
}
