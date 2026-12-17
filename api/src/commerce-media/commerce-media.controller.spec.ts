import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { CommerceMediaController } from './commerce-media.controller';

describe('Catalog media authorization',()=>{
  const guard=new RolesGuard(new Reflector());
  it.each([['admin',true,true],['employee',true,false],['supplier',false,false],['accountant',false,false],[undefined,false,false]])('role %s',(role,edit,approval)=>{
    for(const [handler,method,allowed] of [['image','GET',edit],['upload','POST',edit],['gallery','PUT',edit],['remove','DELETE',edit],['approve','PUT',approval]] as const){
      const ctx={getClass:()=>CommerceMediaController,getHandler:()=>CommerceMediaController.prototype[handler],switchToHttp:()=>({getRequest:()=>({method,user:role?{role,permissions:{products:true}}:undefined})})} as unknown as ExecutionContext;
      expect(guard.canActivate(ctx)).toBe(allowed);
    }
  });
});
