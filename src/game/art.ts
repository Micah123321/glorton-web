import type {CharacterId,Fighter} from './model';
import {drawOriginalFighter,originalPortrait} from './original-assets';

export function portraitSvg(character:CharacterId,skin='red'):string {
 return originalPortrait(character,['red','blue','green','orange'].includes(skin)?skin:'red');
}

export function drawFighter(context:CanvasRenderingContext2D,fighter:Readonly<Fighter>,timeMs:number):void {
 drawOriginalFighter(context,fighter,timeMs);
}
