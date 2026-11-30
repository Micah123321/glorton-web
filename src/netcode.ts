import { ArenaEngine, type EngineSnapshot } from './game/engine';
import { idleInput, type CombatEvent, type ControlInput } from './game/model';
import { HISTORY_FRAMES, MAX_PREDICTION, predictInput } from './online-protocol';

const INPUT_KEYS = ['left', 'right', 'down', 'shield', 'jump', 'punch', 'special', 'upModifier', 'downModifier', 'superDirection', 'punchPressed', 'specialPressed', 'jumpPressed', 'superPressed', 'superHeld', 'aimUp', 'aimDown'] as const;
const sameControl=(a:ControlInput,b:ControlInput)=>INPUT_KEYS.every(key=>(a[key]??(key==='superDirection'?0:false))===(b[key]??(key==='superDirection'?0:false)));
const copyInputs = (inputs: ControlInput[]): ControlInput[] => inputs.map(input => ({...input}));
const sameInputs = (a: ControlInput[], b: ControlInput[]): boolean => a.length === b.length && a.every((input, seat) => INPUT_KEYS.every(key => input[key] === b[seat][key]));

/** Frames count completed steps; the first input belongs to frame 1. */
export class RollbackSession {
  public frame = 0;
  public confirmedFrame = 0;
  public rollbackCount = 0;
  public snapshotCorrections = 0;
  public snapshotsMatched = 0;
  public predictionLimit = MAX_PREDICTION;
  public inputLead = 0;
  public replayedFrames = 0;
  public visualFrame = 0;
  private readonly visualHistory = new Map<number,EngineSnapshot>();
  private readonly relayedInputs=new Map<number,Map<number,ControlInput>>();
  public relayedFrames=0;
  public visualState(frame:number):EngineSnapshot|undefined {return this.visualHistory.get(frame);}
  private rememberConfirmed(){
    let end=this.confirmedFrame;
    while(end<this.frame){const next=end+1;if(!this.actualInputs.has(next)&&this.engine.fighters.some((_,seat)=>seat!==this.localSeat&&!this.engine.config.ai?.[seat]&&!this.relayedInputs.get(next)?.has(seat)))break;end=next;}
    end=Math.min(this.frame,end);
    for(let frame=Math.max(0,Math.min(this.visualFrame+1,this.visualDirty),end-HISTORY_FRAMES);frame<=end;frame++){
      const state=this.snapshots.get(frame);if(state){this.visualHistory.set(frame,state);this.visualFrame=frame;}
    }
    this.visualDirty=Infinity;
    for(const frame of this.visualHistory.keys())if(frame<this.visualFrame-HISTORY_FRAMES)this.visualHistory.delete(frame);
  }
  private visualDirty=Infinity;
  private syncNeeded = false;
  private snapshotFrame = 0;
  private readonly snapshotVersion: EngineSnapshot['version'];
  private readonly localInputs = new Map<number, ControlInput>();
  private readonly actualInputs = new Map<number, ControlInput[]>();
  private readonly usedInputs = new Map<number, ControlInput[]>();
  private readonly snapshots = new Map<number, EngineSnapshot>();

  constructor(public readonly engine: ArenaEngine, public readonly localSeat: number) {
    if (!Number.isInteger(localSeat) || localSeat < 0 || localSeat >= engine.fighters.length || engine.config.ai?.[localSeat]) throw new RangeError('Invalid local seat');
    engine.events.length = 0;
    const state = engine.exportState();
    this.snapshotVersion = state.version;
    this.snapshots.set(0, state);this.visualHistory.set(0,state);
    this.usedInputs.set(0, this.networkInputs(state.memory.map(memory => memory.previous)));
  }

  public get needsSync(): boolean { return this.syncNeeded; }
  public heldLocalInput():ControlInput {return predictInput(this.localInputs.get(this.frame)??this.usedInputs.get(this.frame)?.[this.localSeat]??idleInput());}

  public advance(input: ControlInput): CombatEvent[] {
    this.engine.events.length = 0;
    if (this.syncNeeded || this.frame - this.confirmedFrame >= this.predictionLimit) return [];
    this.localInputs.set(this.frame + 1, {...input});
    const events = this.simulate();
    this.prune();
    return events;
  }

  public confirm(frame: number, inputs: ControlInput[]): void {
    this.confirmBatch([{frame,inputs}]);
  }

  public confirmBatch(batch: readonly {frame:number;inputs:ControlInput[]}[],relays:readonly {frame:number;seat:number;input:ControlInput}[]=[]): void {
    this.engine.events.length = 0;
    let earliest = Infinity;
    const authoritativeFrames=new Set(batch.map(entry=>entry.frame));
    for(const {frame,seat,input} of relays){
      if(!Number.isSafeInteger(frame)||frame<=this.confirmedFrame||frame>this.frame+HISTORY_FRAMES||!Number.isInteger(seat)||seat<0||seat>=this.engine.fighters.length||seat===this.localSeat||this.engine.config.ai?.[seat]||this.actualInputs.has(frame)||authoritativeFrames.has(frame))continue;
      let inputs=this.relayedInputs.get(frame);if(!inputs){inputs=new Map();this.relayedInputs.set(frame,inputs);}if(inputs.has(seat))continue;
      inputs.set(seat,{...input});this.relayedFrames++;
      const used=this.usedInputs.get(frame)?.[seat];if(frame<=this.frame&&(!used||!sameControl(used,input)))earliest=Math.min(earliest,frame);
    }
    for (const {frame,inputs} of batch) {
      this.checkFrame(frame,1);
      if(inputs.length!==this.engine.fighters.length)throw new RangeError('Input seat count differs from engine');
      if(frame<=this.snapshotFrame)continue;
      const actual=this.networkInputs(inputs);this.actualInputs.set(frame,actual);
      const used=this.usedInputs.get(frame);
      if(frame<=this.frame&&(!used||!sameInputs(used,actual)))earliest=Math.min(earliest,frame);
    }
    while(this.actualInputs.has(this.confirmedFrame+1))this.confirmedFrame++;
    if(Number.isFinite(earliest)){
      const state=this.snapshots.get(earliest-1);
      if(!state)this.syncNeeded=true;
      else{this.visualDirty=Math.min(this.visualDirty,earliest);const target=this.frame;this.engine.importState(state);this.frame=earliest-1;this.rollbackCount++;this.replay(target);}
    }
    this.prune();
  }

  public applySnapshot(frame: number, state: EngineSnapshot): void {
    this.checkFrame(frame, 0);
    // Validate before stale/matching fast paths so mixed protocol histories never enter the session.
    if (!state || state.version !== this.snapshotVersion || state.stepMs !== this.engine.stepMs) throw new RangeError('Incompatible engine snapshot');
    this.engine.events.length = 0;
    if (frame < this.snapshotFrame) return;
    const known = this.snapshots.get(frame);
    if (!this.syncNeeded && known && JSON.stringify(known) === JSON.stringify(state)) {
      this.snapshotFrame = frame;
      this.confirmedFrame = Math.max(this.confirmedFrame, frame);
      while (this.actualInputs.has(this.confirmedFrame + 1)) this.confirmedFrame++;
      this.snapshotsMatched++;
      this.prune();
      return;
    }
    this.snapshotCorrections++;
    const target = Math.max(frame, this.frame);
    this.engine.importState(state);
    this.frame = frame;
    this.snapshotFrame = frame;
    this.confirmedFrame = Math.max(this.confirmedFrame, frame);
    while (this.actualInputs.has(this.confirmedFrame + 1)) this.confirmedFrame++;
    this.syncNeeded = false;
    this.snapshots.clear();
    this.snapshots.set(frame, this.engine.exportState());
    for(const key of this.visualHistory.keys())if(key>=frame)this.visualHistory.delete(key);
    this.visualHistory.set(frame,this.snapshots.get(frame)!);this.visualFrame=frame;
    this.usedInputs.clear();
    this.usedInputs.set(frame, this.networkInputs(this.actualInputs.get(frame) ?? state.memory.map(memory => memory.previous)));
    // Keep every received confirmation after the snapshot, including ones beyond the old frontier.
    for (const key of this.localInputs.keys()) if (key <= frame) this.localInputs.delete(key);
    for (const key of this.actualInputs.keys()) if (key <= frame) this.actualInputs.delete(key);
    this.replay(target);
    this.prune();
  }

  private checkFrame(frame: number, minimum: number): void {
    if (!Number.isSafeInteger(frame) || frame < minimum) throw new RangeError('Invalid frame');
  }

  // CPU controls are deterministic engine state, not network input or relay dependencies.
  private networkInputs(inputs:ControlInput[]):ControlInput[] {return inputs.map((input,seat)=>this.engine.config.ai?.[seat]?idleInput():{...input});}

  private simulate(): CombatEvent[] {
    const next = this.frame + 1;
    const previous = this.usedInputs.get(this.frame);
    const inputs = this.actualInputs.get(next) ?? this.engine.fighters.map((_, seat) => this.engine.config.ai?.[seat] ? idleInput() : seat === this.localSeat
      ? {...this.localInputs.get(next)!}
      : {...(this.relayedInputs.get(next)?.get(seat)??predictInput(previous?.[seat] ?? idleInput()))});
    this.engine.events.length = 0;
    this.engine.step(copyInputs(inputs));
    const events = this.engine.events.splice(0);
    this.frame = next;
    this.usedInputs.set(next, copyInputs(inputs));
    this.snapshots.set(next, this.engine.exportState());
    return events;
  }

  private replay(target: number): void {
    while (this.frame < target) {
      if (!this.actualInputs.has(this.frame + 1) && !this.localInputs.has(this.frame + 1)) {
        this.syncNeeded = true;
        break;
      }
      this.simulate();this.replayedFrames++;
    }
    this.engine.events.length = 0;
  }

  private prune(): void {
    if(!this.syncNeeded)this.rememberConfirmed();
    const oldest = Math.max(this.snapshotFrame, this.frame - HISTORY_FRAMES);
    for (const key of this.snapshots.keys()) if (key < oldest) this.snapshots.delete(key);
    for (const key of this.usedInputs.keys()) if (key < oldest) this.usedInputs.delete(key);
    for (const key of this.localInputs.keys()) if (key <= oldest) this.localInputs.delete(key);
    for (const key of this.actualInputs.keys()) if (key <= oldest) this.actualInputs.delete(key);
    for(const key of this.relayedInputs.keys())if(key<=this.confirmedFrame||key<=oldest)this.relayedInputs.delete(key);
  }
}
