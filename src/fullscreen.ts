export class GameFullscreen {
 private expanded=false;
 constructor(private root:HTMLElement,private changed:()=>void){}
 get active(){return this.expanded;}
 sync(){
  this.root.classList.toggle('game-fullscreen',this.active);
  document.querySelectorAll<HTMLButtonElement>('[data-action=fullscreen]').forEach(button=>{button.setAttribute('aria-label',this.active?'退出网页全屏':'进入网页全屏');button.setAttribute('aria-pressed',String(this.active));button.title=this.active?'退出网页全屏（Esc）':'在浏览器页面内铺满';});
  this.changed();
 }
 set(active:boolean){this.expanded=active;this.sync();}
 toggle(){this.set(!this.active);}
 leave(){if(this.active)this.set(false);}
}
