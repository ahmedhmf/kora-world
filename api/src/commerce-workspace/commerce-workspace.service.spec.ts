import { parseWorkspacePage } from './commerce-workspace.service';

describe('Commerce workspace filters',()=>{
  it('uses a bounded default and accepts search and exact state filters',()=>{
    expect(parseWorkspacePage({},['draft'])).toEqual({offset:0,search:'',filter:''});
    expect(parseWorkspacePage({offset:'25',search:' Derby ',filter:'draft'},['draft'])).toEqual({offset:25,search:'Derby',filter:'draft'});
  });
  it.each([{offset:'-1'},{offset:'1000000'},{offset:'1.5'},{search:['a','b']},{search:'x'.repeat(101)},{filter:'unknown'},{limit:'999'}])('rejects invalid filters %p',q=>{
    expect(()=>parseWorkspacePage(q,['draft'])).toThrow();
  });
});
