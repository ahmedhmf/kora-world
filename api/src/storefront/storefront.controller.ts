import { Controller, Get, Header, Param, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { parseImageWidth } from './public-image-variants';
import { StorefrontService } from './storefront.service';

// Deliberately anonymous, read-only and separate from authenticated ERP controllers.
@Controller('storefront/v1/products')
export class StorefrontController {
  constructor(private readonly storefront:StorefrontService){}
  @Get()
  @Header('Cache-Control','no-store')
  catalog(@Query() raw:Record<string,unknown>){return this.storefront.catalog(raw);}
  @Get(':slug')
  @Header('Cache-Control','no-store')
  product(@Param('slug') slug:string,@Query('locale') locale:unknown){return this.storefront.product(slug,locale);}
  @Get(':slug/rotation/:id/poster')
  @Header('Cache-Control','no-store')
  @Header('X-Content-Type-Options','nosniff')
  @Header('Cross-Origin-Resource-Policy','cross-origin')
  async rotationPoster(@Param('slug') slug:string,@Param('id') id:string){
    return new StreamableFile(await this.storefront.rotation(slug,id,true),{type:'image/webp',disposition:'inline'});
  }
  @Get(':slug/rotation/:id')
  @Header('Cache-Control','no-store')
  @Header('X-Content-Type-Options','nosniff')
  @Header('Cross-Origin-Resource-Policy','cross-origin')
  async rotation(@Param('slug') slug:string,@Param('id') id:string){
    return new StreamableFile(await this.storefront.rotation(slug,id),{type:'image/webp',disposition:'inline'});
  }
  @Get(':slug/media/:id')
  @Header('Cache-Control','no-store')
  @Header('X-Content-Type-Options','nosniff')
  @Header('Cross-Origin-Resource-Policy','cross-origin')
  async media(@Param('slug') slug:string,@Param('id') id:string,@Query('w') raw:unknown,@Req() req:Request,@Res({passthrough:true}) res:Response){
    const width=parseImageWidth(raw);
    const data=await this.storefront.media(slug,id,width);
    // Originals retain the prior no-store contract. Resized images can be
    // stored but must revalidate with the publication check on every reuse.
    if(width){
      const etag='"'+createHash('sha256').update(data).digest('hex')+'"';
      res.setHeader('Cache-Control','public, no-cache, must-revalidate');
      res.setHeader('ETag',etag);
      const tags=req.headers['if-none-match']?.split(',').map(t=>t.trim().replace(/^W\//,''))??[];
      if(tags.includes(etag)||tags.includes('*')){res.status(304);return;}
    }
    return new StreamableFile(data,{type:'image/webp',disposition:'inline'});
  }
}
