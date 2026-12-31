import sharp from 'sharp';
import { MAX_UPLOAD_BYTES, sanitizeImage } from './catalog-image';
import { parseGallery } from './commerce-media.service';

const id='11111111-1111-4111-8111-111111111111';
function file(buffer:Buffer,originalname='sample.png',mimetype='image/png') {return {buffer,originalname,mimetype,size:buffer.length};}
describe('Catalog image validation and sanitization',()=>{
  let png:Buffer;
  beforeAll(async()=>{png=await sharp({create:{width:120,height:80,channels:3,background:'red'}}).png().toBuffer();});
  it('decodes an actual image and re-encodes to safe WebP',async()=>{
    const result=await sanitizeImage(file(png));
    expect(result).toMatchObject({width:120,height:80,contentType:'image/webp'});
    expect((await sharp(result.data).metadata()).format).toBe('webp');
    expect((await sharp(result.data).metadata()).exif).toBeUndefined();
  });
  it('accepts actual JPEG and WebP files',async()=>{
    const jpeg=await sharp(png).jpeg().toBuffer();
    const webp=await sharp(png).webp().toBuffer();
    expect((await sanitizeImage(file(jpeg,'test.jpg','image/jpeg'))).width).toBe(120);
    expect((await sanitizeImage(file(webp,'test.webp','image/webp'))).height).toBe(80);
  });
  it('rejects spoofed MIME, wrong extension, invalid and truncated images',async()=>{
    await expect(sanitizeImage(file(Buffer.from('<html>bad</html>')))).rejects.toThrow();
    await expect(sanitizeImage(file(png,'test.jpg','image/jpeg'))).rejects.toThrow();
    await expect(sanitizeImage(file(png,'test.svg','image/svg+xml'))).rejects.toThrow();
    await expect(sanitizeImage(file(png.subarray(0,40)))).rejects.toThrow();
    await expect(sanitizeImage(file(png,'test.png','image/jpeg'))).rejects.toThrow();
  });
  it('enforces input dimensions and bytes, and resizes large valid images',async()=>{
    const small=await sharp({create:{width:32,height:80,channels:3,background:'white'}}).png().toBuffer();
    await expect(sanitizeImage(file(small))).rejects.toThrow();
    await expect(sanitizeImage(file(Buffer.alloc(MAX_UPLOAD_BYTES+1)))).rejects.toThrow();
    const big=await sharp({create:{width:3000,height:1500,channels:3,background:'blue'}}).png().toBuffer();
    expect(await sanitizeImage(file(big))).toMatchObject({width:2400,height:1200});
  });
  it('requires valid unique UUIDs and at most one primary image',()=>{
    const item={id,isPrimary:true,altEn:'Photo',altAr:'صورة'};
    expect(parseGallery({revision:1,items:[item]}).items).toEqual([item]);
    expect(()=>parseGallery({revision:1,items:[item,item]})).toThrow();
    expect(()=>parseGallery({revision:1,items:[item,{...item,id:'22222222-2222-4222-8222-222222222222'}]})).toThrow();
    expect(()=>parseGallery({revision:1,items:[{...item,id:'../invoice.pdf'}]})).toThrow();
    expect(()=>parseGallery({revision:1,items:[{...item,approved:true}]})).toThrow();
    expect(parseGallery({revision:1,items:[{...item,variantIds:[1,2]}]}).items[0].variantIds).toEqual([1,2]);
    for (const variantIds of [[1,1],[0],['1'],null]) {
      expect(()=>parseGallery({revision:1,items:[{...item,variantIds}]})).toThrow();
    }
  });
});
