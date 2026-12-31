import { Body, Controller, Delete, Get, Header, Param, ParseIntPipe, Post, Put, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { CatalogUpload,MAX_UPLOAD_BYTES } from './catalog-image';
import { CommerceMediaService } from './commerce-media.service';

@Controller('catalog-media/:listingId')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CommerceMediaController {
  constructor(private readonly media:CommerceMediaService) {}
  @Post('upload')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:MAX_UPLOAD_BYTES,files:1,fields:1,parts:3}}))
  upload(@Param('listingId',ParseIntPipe) id:number,@Body('revision',ParseIntPipe) revision:number,@UploadedFile() file:CatalogUpload|undefined,@Req() req:AuthenticatedRequest,@Query('productId',new ParseIntPipe({optional:true})) productId?:number) {
    return this.media.upload(id,revision,req.user.sub,file,productId);
  }
  @Put('gallery')
  gallery(@Param('listingId',ParseIntPipe) id:number,@Body() body:unknown,@Req() req:AuthenticatedRequest) { return this.media.gallery(id,body,req.user.sub); }
  @Put(':mediaId/approval')
  @Roles('admin')
  approve(@Param('listingId',ParseIntPipe) id:number,@Param('mediaId') mediaId:string,@Body() body:unknown,@Req() req:AuthenticatedRequest) {
    return this.media.approve(id,mediaId,body,req.user.sub);
  }
  @Delete(':mediaId')
  remove(@Param('listingId',ParseIntPipe) id:number,@Param('mediaId') mediaId:string,@Query('revision',ParseIntPipe) revision:number,@Req() req:AuthenticatedRequest) {
    return this.media.remove(id,mediaId,revision,req.user.sub);
  }
  @Get(':mediaId/image')
  @Header('Cache-Control','private, no-store')
  @Header('X-Content-Type-Options','nosniff')
  async image(@Param('listingId',ParseIntPipe) id:number,@Param('mediaId') mediaId:string) {
    return new StreamableFile(await this.media.image(id,mediaId), {type:'image/webp',disposition:'inline'});
  }
}
