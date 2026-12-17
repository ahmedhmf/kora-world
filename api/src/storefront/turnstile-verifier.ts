import { Injectable, BadRequestException, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class TurnstileVerifier {
  async verify(token:string){
    const secret=process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET;
    const hosts=(process.env.COMMERCE_CHECKOUT_TURNSTILE_HOSTS??'korafc.com,www.korafc.com').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean);
    if(!secret||!hosts.length)throw new ServiceUnavailableException('Guest checkout verification is not configured');
    let body:{success?:unknown;hostname?:unknown;action?:unknown};
    try{
      const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:token}),redirect:'error',signal:AbortSignal.timeout(6000)});
      if(!response.ok)throw Error('verification unavailable');
      body=await response.json();
    }catch{throw new ServiceUnavailableException('Guest checkout verification unavailable');}
    if(body?.success!==true||typeof body.hostname!=='string'||!hosts.includes(body.hostname.toLowerCase())||body.action!=='kora_checkout')
      throw new BadRequestException('Checkout verification failed; complete a new challenge');
  }
}
