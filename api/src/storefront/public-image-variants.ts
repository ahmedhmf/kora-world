import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import sharp from 'sharp';

export const PUBLIC_IMAGE_WIDTHS = [320,640,960,1280] as const;
export function parseImageWidth(raw:unknown):number|undefined {
  if(raw===undefined)return undefined;
  if(typeof raw!=='string'||!PUBLIC_IMAGE_WIDTHS.some(w=>String(w)===raw))
    throw new BadRequestException('Unsupported image width');
  return Number(raw);
}

// Only published, sanitized immutable media UUIDs are passed by StorefrontService.
// Fixed sizes, coalesced requests, bounded memory and concurrency protect the VPS.
export class PublicImageVariants {
  private readonly cache=new Map<string,Buffer>();
  private readonly pending=new Map<string,Promise<Buffer>>();
  private bytes=0;
  private readonly maxBytes=24*1024*1024;
  cached(id:string,width:number):Buffer|undefined{
    const key=id+':'+width,cached=this.cache.get(key);
    if(cached){this.cache.delete(key);this.cache.set(key,cached);}
    return cached;
  }
  async get(id:string,width:number,source:Buffer):Promise<Buffer>{
    if(!PUBLIC_IMAGE_WIDTHS.some(w=>w===width))throw new BadRequestException('Unsupported image width');
    const key=id+':'+width;
    const cached=this.cached(id,width);
    if(cached)return cached;
    const current=this.pending.get(key);
    if(current)return current;
    if(this.pending.size>=4)throw new ServiceUnavailableException('Image resizing busy; retry the original image');
    const task=sharp(source,{failOn:'warning',limitInputPixels:2400*2400,sequentialRead:true})
      .resize({width,withoutEnlargement:true})
      .webp({quality:86,effort:3}).toBuffer().then(data=>{
        if(data.length<=this.maxBytes){
          while(this.cache.size>=128||this.bytes+data.length>this.maxBytes){
            const first=this.cache.entries().next().value;
            if(!first)break;
            this.cache.delete(first[0]);this.bytes-=first[1].length;
          }
          this.cache.set(key,data);this.bytes+=data.length;
        }
        return data;
      }).finally(()=>this.pending.delete(key));
    this.pending.set(key,task);
    return task;
  }
}
