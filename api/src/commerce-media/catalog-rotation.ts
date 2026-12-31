import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { CatalogUpload, MAX_UPLOAD_BYTES } from './catalog-image';

const MAX_DECODE_PIXELS=80_000_000;
export const MAX_ROTATION_FRAMES=180;
export interface RotationFrames { id:string; width:number; height:number; columns:number; delays:number[]; }
export interface CatalogRotation extends RotationFrames { productId:number|null; approved:boolean; }
export interface SanitizedRotation extends Omit<RotationFrames,'id'> { data:Buffer; poster:Buffer; }

// Decode and rebuild a bounded transparent WebP atlas; never serve original GIF bytes.
// libvips composites partial GIF frames and handles disposal before returning the pages.
export async function sanitizeRotation(file:CatalogUpload|undefined):Promise<SanitizedRotation>{
  if(!file||!Buffer.isBuffer(file.buffer)||file.size!==file.buffer.length||file.size<1||file.size>MAX_UPLOAD_BYTES||
     !/\.gif$/i.test(file.originalname)||file.mimetype!=='image/gif')
    throw new BadRequestException('Upload an animated GIF up to 8 MB.');
  try {
    const source=sharp(file.buffer,{animated:true,failOn:'warning',limitInputPixels:MAX_DECODE_PIXELS});
    const m=await source.metadata(),count=m.pages??0,w=m.width??0,h=m.pageHeight??0;
    if(m.format!=='gif'||count<2||count>MAX_ROTATION_FRAMES||w<64||h<64||w>2400||h>2400||w*h*count>MAX_DECODE_PIXELS)
      throw Error('Unsupported GIF size');
    const columns=Math.ceil(Math.sqrt(count)),rows=Math.ceil(count/columns);
    const cell=Math.min(384,Math.floor(2880/Math.max(columns,rows)));
    const {data:raw,info}=await source.resize({width:cell,height:cell,fit:'inside',withoutEnlargement:true})
      .toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const width=info.width,height=info.pageHeight??0;
    if(info.channels!==4||info.pages!==count||width<64||height<64||raw.length!==width*height*count*4)
      throw Error('Invalid decoded frames');
    const atlasWidth=width*columns,atlasHeight=height*rows,atlas=Buffer.alloc(atlasWidth*atlasHeight*4);
    for(let i=0;i<count;i++)for(let y=0;y<height;y++){
      const start=(i*height+y)*width*4;
      const target=((Math.floor(i/columns)*height+y)*atlasWidth+(i%columns)*width)*4;
      raw.copy(atlas,target,start,start+width*4);
    }
    const data=await sharp(atlas,{raw:{width:atlasWidth,height:atlasHeight,channels:4}}).webp({quality:85,alphaQuality:100,effort:3}).toBuffer();
    if(data.length>MAX_UPLOAD_BYTES)throw Error('Atlas too large');
    const delays=Array.from({length:count},(_,i)=>Math.min(10000,Math.max(20,Math.round(m.delay?.[i]||100))));
    const poster=await sharp(raw.subarray(0,width*height*4),{raw:{width,height,channels:4}}).webp({quality:90,alphaQuality:100}).toBuffer();
    if(poster.length>524288)throw Error('Poster too large');
    return {data,poster,width,height,columns,delays};
  }catch{
    throw new BadRequestException('Invalid rotation GIF. Use 2–180 frames, 64–2400 px per side, up to 80 million total decoded pixels and 8 MB.');
  }
}
