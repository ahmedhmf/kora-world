import {Controller,Get,Header,ServiceUnavailableException} from '@nestjs/common';
import {DataSource} from 'typeorm';
import {SkipThrottle} from '@nestjs/throttler';

@Controller('health')
@SkipThrottle()
export class HealthController{
 constructor(private readonly db:DataSource){}
 @Get('live') @Header('Cache-Control','no-store') live(){return {status:'ok'};}
 @Get('ready') @Header('Cache-Control','no-store') async ready(){
  // Bounded wait and shared in-flight probe so polling cannot exhaust the pool.
  if(!this.inFlight){
   this.inFlight=this.db.query('SELECT 1').then(()=>true,()=>false).finally(()=>{this.inFlight=null;});
  }
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const ready=await Promise.race([this.inFlight,new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),1500);})]);
   if(!ready)throw new ServiceUnavailableException('Not ready');
   return {status:'ok'};
  }finally{if(timer)clearTimeout(timer);}
 }
 private inFlight:Promise<boolean>|null=null;
}
