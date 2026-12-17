import { Controller, Get, Header, Param, Query, StreamableFile } from '@nestjs/common';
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
  @Get(':slug/media/:id')
  @Header('Cache-Control','no-store')
  @Header('X-Content-Type-Options','nosniff')
  @Header('Cross-Origin-Resource-Policy','cross-origin')
  async media(@Param('slug') slug:string,@Param('id') id:string){
    return new StreamableFile(await this.storefront.media(slug,id),{type:'image/webp',disposition:'inline'});
  }
}
