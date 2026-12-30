import {createInput,message,supportEnabled,reference} from './support-policy';
import {supportEmail} from './support-notification';
import {storefrontCorsOptions} from '../storefront/storefront-cors';
describe('support policy',()=>{
 it('accepts multiline customer messages and rejects empty, control and oversized messages',()=>{expect(message(' hello\nworld ')).toBe('hello\nworld');for(const v of ['', 'a\u0000b','x'.repeat(4001)])expect(()=>message(v)).toThrow();});
 it('requires explicit order ownership path rather than accepting arbitrary guest order IDs',()=>{const b={requestKey:'12345678-1234-1234-1234-123456789012',locale:'ar',category:'warranty',subject:'Defect',message:'Details',name:'Guest',email:'TEST@example.com',phone:'',turnstileToken:'proof'};expect(createInput(b,false).email).toBe('test@example.com');expect(()=>createInput({...b,orderId:1},false)).toThrow();expect(()=>createInput({...b,category:'invalid'},false)).toThrow();});
 it('keeps guest CORS credential-free; gates support separately',()=>{expect(supportEnabled({COMMERCE_STOREFRONT_ENABLED:'true'})).toBe(false);const env={NODE_ENV:'production',COMMERCE_STOREFRONT_ORIGINS:'https://korafc.com'};expect(storefrontCorsOptions('/storefront/v1/support/tickets','https://korafc.com',env)).toMatchObject({origin:true,credentials:false});expect(storefrontCorsOptions('/storefront/v1/account/support/tickets','https://korafc.com',env)).toMatchObject({origin:true,credentials:true});});
 it('does not put message bodies into notification emails',()=>{const p=supportEmail('test@example.com','shop@korafc.com','verify','ar',reference(1),'https://korafc.com/support-link.html#ar.token');expect(p.subject).toContain('KS-000001');expect(p.textContent).toContain('https://korafc.com/support-link.html#');});
});
