import sharp from 'sharp';
import { sanitizeRotation } from './catalog-rotation';
describe('rotation GIF sanitation',()=>{
  it('creates a transparent frame atlas in GIF order with exact delays',async()=>{
    const pixels=Buffer.alloc(64*64*2*4);
    for(let i=0;i<64*64;i++){
      pixels[i*4]=255;pixels[i*4+3]=i===0?0:255;
      pixels[(64*64+i)*4+1]=255;pixels[(64*64+i)*4+3]=i===0?0:255;
    }
    const gif=await sharp(pixels,{raw:{width:64,height:128,channels:4,pageHeight:64}}).gif({delay:[100,230]}).toBuffer();
    const r=await sanitizeRotation({originalname:'ball.gif',mimetype:'image/gif',size:gif.length,buffer:gif});
    expect(r).toMatchObject({width:64,height:64,columns:2,delays:[100,230]});
    const {data,info}=await sharp(r.data).raw().toBuffer({resolveWithObject:true});
    expect(info).toMatchObject({width:128,height:64,channels:4});
    expect(data[3]).toBe(0);
    expect(data[(32*128+32)*4]).toBeGreaterThan(200);
    expect(data[(32*128+96)*4+1]).toBeGreaterThan(200);
    const poster=await sharp(r.poster).raw().toBuffer({resolveWithObject:true});
    expect(poster.info).toMatchObject({width:64,height:64,channels:4});
    expect(poster.data[3]).toBe(0);
    expect(poster.data[(32*64+32)*4]).toBeGreaterThan(200);
  });
  it('rejects fake, single-frame and oversized inputs',async()=>{
    const gif=await sharp({create:{width:64,height:64,channels:3,background:'red'}}).gif().toBuffer();
    const file={originalname:'ball.gif',mimetype:'image/gif',size:gif.length,buffer:gif};
    await expect(sanitizeRotation(file)).rejects.toThrow('Invalid rotation GIF');
    await expect(sanitizeRotation({...file,mimetype:'image/png'})).rejects.toThrow('animated GIF');
    await expect(sanitizeRotation({...file,buffer:Buffer.alloc(8*1024*1024+1),size:8*1024*1024+1})).rejects.toThrow('animated GIF');
  });
});
