import sharp from 'sharp';
import { parseImageWidth, PublicImageVariants } from './public-image-variants';
describe('bounded public image variants',()=>{
  it('only accepts fixed widths',()=>{
    expect(parseImageWidth(undefined)).toBeUndefined();
    expect(parseImageWidth('320')).toBe(320);
    for(const v of ['321','2400','-1','0320',['320'],320])expect(()=>parseImageWidth(v)).toThrow();
  });
  it('preserves aspect ratio and WebP format, deduplicates concurrent transforms',async()=>{
    const source=await sharp({create:{width:800,height:400,channels:3,background:'red'}}).webp().toBuffer();
    const cache=new PublicImageVariants();
    const [a,b]=await Promise.all([cache.get('test',320,source),cache.get('test',320,source)]);
    expect(a).toBe(b);
    expect(await sharp(a).metadata()).toMatchObject({width:320,height:160,format:'webp'});
    expect(await cache.get('test',320,source)).toBe(a);
  });
});
