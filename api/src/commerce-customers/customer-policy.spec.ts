import {accountEnabled,email,hashPassword,newToken,tokenHash,verifyPassword,validToken} from './customer-policy';
import {storefrontCorsOptions} from '../storefront/storefront-cors';
describe('customer account policy',()=>{
 it('normalizes email without trusting alias equivalence',()=>{expect(email(' Person+shop@Example.COM ')).toBe('person+shop@example.com');expect(()=>email('not an email')).toThrow();});
 it('hashes unique tokens and passwords and verifies without plaintext',async()=>{const t=newToken();expect(validToken(t)).toBe(true);expect(tokenHash(t)).toHaveLength(64);const h=await hashPassword('a long password');expect(h).not.toContain('a long password');expect(await verifyPassword('a long password',h)).toBe(true);expect(await verifyPassword('wrong',h)).toBe(false);});
 it('gates accounts separately and isolates credentialed CORS',()=>{expect(accountEnabled({COMMERCE_STOREFRONT_ENABLED:'true'})).toBe(false);const env={NODE_ENV:'production',COMMERCE_STOREFRONT_ORIGINS:'https://korafc.com'};expect(storefrontCorsOptions('/storefront/v1/account/session','https://korafc.com',env)).toMatchObject({origin:true,credentials:true});expect(storefrontCorsOptions('/storefront/v1/account/session','https://bad.example',env)).toMatchObject({origin:false});expect(storefrontCorsOptions('/storefront/v1/products','https://korafc.com',env)).toMatchObject({credentials:false});});
});
