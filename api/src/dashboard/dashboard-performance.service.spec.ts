import { DataSource } from 'typeorm';
import { DashboardPerformanceService } from './dashboard-performance.service';
import type { ActiveUser } from '../auth/interfaces/authenticated-request.interface';

const user = (role:string, permissions?:Record<string,boolean>): ActiveUser => ({role,sub:17,name:'Test',email:'test@example.com',permissions});

describe('DashboardPerformanceService permissions and target persistence', () => {
  it('denies suppliers and accountants without financial reports before querying', async () => {
    const query=jest.fn();const service=new DashboardPerformanceService({query} as unknown as DataSource);
    await expect(service.overview(user('supplier'),'2026-12','month')).rejects.toThrow();
    await expect(service.overview(user('accountant',{financialReports:false}),'2026-12','month')).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
  it('only allows administrators to write or delete company targets', async () => {
    const query=jest.fn();const service=new DashboardPerformanceService({query} as unknown as DataSource);
    for(const role of ['employee','supplier','accountant']){
      await expect(service.saveTarget(user(role),{})).rejects.toThrow();
      await expect(service.deleteTarget(user(role),1)).rejects.toThrow();
    }
    expect(query).not.toHaveBeenCalled();
  });
  it('upserts an exact currency-scoped target with the authenticated actor',async()=>{
    const query=jest.fn().mockResolvedValue([{id:9}]);const service=new DashboardPerformanceService({query} as unknown as DataSource);
    await expect(service.saveTarget(user('admin'),{month:'2026-12',period:'quarter',metric:'revenue',scope:'EGP',value:'100.25'})).resolves.toEqual({id:9});
    expect(query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'),['quarter','2026-10-01','revenue','EGP',null,'10025',17]);
  });
  it('computes actuals without combining currencies',async()=>{
    const query=jest.fn()
      .mockResolvedValueOnce([{id:1,name:'Ball',category:'football',units:3,active:true,exists:true}])
      .mockResolvedValueOnce([{id:1,currency:'EGP',cents:'12000'}])
      .mockResolvedValueOnce([{id:2,name:'Club',units:3,exists:true}])
      .mockResolvedValueOnce([{id:2,currency:'EGP',cents:'12000'}])
      .mockResolvedValueOnce([{id:2,currency:'EGP',cents:'4000'}])
      .mockResolvedValueOnce([{currency:'EGP',cents:'12000'},{currency:'USD',cents:'500'}])
      .mockResolvedValueOnce([{count:2}])
      .mockResolvedValueOnce([{id:1,metric:'revenue',scope:'EGP',value:'15000'},{id:2,metric:'balls',scope:'',value:'10'}]);
    const d=await new DashboardPerformanceService({query} as unknown as DataSource).overview(user('employee'),'2026-12','month');
    expect(d.balls).toBe(3);expect(d.units).toBe(3);expect(d.newCustomers).toBe(2);
    expect(d.targets.map(t=>t.actual)).toEqual(['12000','3']);
    expect(d.canManageTargets).toBe(false);
  });
});
