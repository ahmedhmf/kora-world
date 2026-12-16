import { FounderAccountsController, founderLines } from './founder-accounts.controller';
import type { DataSource } from 'typeorm';
import type { JournalWorkflowService } from './journal-workflow.service';

describe('Founder journal mapping',()=>{
 it('records personal expenses without touching company cash',()=>{
  expect(founderLines('expense',1,2,500000)).toEqual([
   {accountId:2,debitCents:500000,creditCents:0},
   {accountId:1,debitCents:0,creditCents:500000}]);
 });
 it('credits liability for repayable funding',()=>{
  expect(founderLines('loan',1,3,5000000)).toEqual([
   {accountId:3,debitCents:5000000,creditCents:0},
   {accountId:1,debitCents:0,creditCents:5000000}]);
 });
 it('reduces liability and cash for reimbursement',()=>{
  expect(founderLines('repayment',1,3,300000)).toEqual([
   {accountId:1,debitCents:300000,creditCents:0},
   {accountId:3,debitCents:0,creditCents:300000}]);
 });
 it('rejects invalid inputs',()=>{
  expect(()=>founderLines('capital',1,2,100)).toThrow();
  expect(()=>founderLines('expense',1,1,100)).toThrow();
  expect(()=>founderLines('loan',1,2,0)).toThrow();
  expect(()=>founderLines('loan',1,2,1.5)).toThrow();
 });
});

describe('Founder draft cancellation accounting', () => {
 it('excludes cancelled draft evidence and repayment reservations when creating a replacement', async () => {
  const tx = { query: jest.fn()
   .mockResolvedValueOnce([{account_id: 1}])
   .mockResolvedValueOnce([])
   .mockResolvedValueOnce([])
   .mockResolvedValueOnce([{type: 'liability'}])
   .mockResolvedValueOnce([{type: 'asset', code: '1101'}])
   .mockResolvedValueOnce([{available: '10000'}])
   .mockResolvedValueOnce([]) };
  const db = {
   query: jest.fn().mockResolvedValueOnce([{name: 'kora_test'}]).mockResolvedValueOnce([{id: 2}]),
   transaction: jest.fn(async (fn: (m: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const workflow = { createDraft: jest.fn().mockResolvedValue({id: 20}) };
  const controller = new FounderAccountsController(db as unknown as DataSource, workflow as unknown as JournalWorkflowService);
  const req = {user: {sub: 2}} as Parameters<FounderAccountsController['create']>[0];
  expect(await controller.create(req, {
   accountId: 1, otherAccountId: 3, amountCents: 5000, kind: 'repayment',
   date: '2026-12-16', description: 'Replacement repayment', evidenceReference: 'receipt-1', requestKey: 'replacement-1',
  })).toEqual({journalId: 20, status: 'draft'});
  expect(tx.query).toHaveBeenCalledWith(
   expect.stringContaining("NOT (j.posting_status='draft' AND j.archived_at IS NOT NULL)"), [1, 'repayment', 'receipt-1']);
  expect(tx.query).toHaveBeenCalledWith(
   expect.stringContaining("j.posting_status IN ('draft','pending_approval') AND j.archived_at IS NULL"), [1]);
  expect(tx.query).toHaveBeenCalledWith(
   expect.stringContaining("j.posting_status IN ('posted','reversed')"), [1]);
 });
});
