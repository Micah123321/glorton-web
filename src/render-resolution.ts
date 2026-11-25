export type RenderQuality='performance'|'balanced'|'sharp';
const limits={
 performance:{density:2/3,minimum:600,edge:1920,pixels:2_000_000},
 balanced:{density:1,minimum:900,edge:4096,pixels:8_000_000},
 sharp:{density:1.25,minimum:1200,edge:5120,pixels:12_000_000},
} as const;
export function renderResolution(cssWidth:number,cssHeight:number,devicePixelRatio:number,quality:RenderQuality){
 const width=Number.isFinite(cssWidth)?Math.max(1,cssWidth):1,height=Number.isFinite(cssHeight)?Math.max(1,cssHeight):1;
 const dpr=Number.isFinite(devicePixelRatio)?Math.max(.75,Math.min(2,devicePixelRatio)):1,limit=limits[quality];
 const density=Math.min(Math.max(dpr*limit.density,limit.minimum/Math.max(width,height)),limit.edge/Math.max(width,height),Math.sqrt(limit.pixels/(width*height)));
 return {width:Math.max(1,Math.floor(width*density)),height:Math.max(1,Math.floor(height*density))};
}
