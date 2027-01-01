import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Response } from 'express';
import { AttachmentsController } from './attachments.controller';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { Product } from '../products/entities/product.entity';

describe('AttachmentsController', () => {
  const productFind = jest.fn();
  const sampleFind = jest.fn();
  const db = { getRepository: (entity: unknown) => ({ find: entity === Product ? productFind : sampleFind }) } as unknown as DataSource;
  const controller = new AttachmentsController(db);
  const admin = { user: { role: 'admin' } } as AuthenticatedRequest;
  const supplier = { user: { role: 'supplier', supplierId: 7 } } as AuthenticatedRequest;
  let files: string[];
  const response = () => ({ sendFile: jest.fn(), download: jest.fn(), setHeader: jest.fn(), type: jest.fn() });
  const put = async (ext: string, buffer: Buffer) => {
    const name = randomUUID() + ext;
    await fs.promises.writeFile(path.join(process.cwd(), 'uploads', name), buffer);
    files.push(name);
    return name;
  };
  beforeEach(() => {
    files = [];
    productFind.mockReset().mockResolvedValue([]);
    sampleFind.mockReset().mockResolvedValue([]);
  });
  afterEach(async () => {
    await Promise.all(files.map(name => fs.promises.unlink(path.join(process.cwd(), 'uploads', name))));
  });

  it('stores a valid PDF with a generated name', async () => {
    const upload = await controller.uploadFile({ originalname: 'invoice.pdf', mimetype: 'application/pdf', size: 8, buffer: Buffer.from('%PDF-1.7') });
    files.push(upload.path);
    expect(upload.name).toBe('invoice.pdf');
    expect(upload.path).toMatch(/^[a-f0-9-]+\.pdf$/);
    expect(await fs.promises.readFile(path.join(process.cwd(), 'uploads', upload.path), 'utf8')).toBe('%PDF-1.7');
  });
  it('rejects missing file', async () => {
    await expect(controller.uploadFile(undefined!)).rejects.toThrow(BadRequestException);
  });
  it.each([
    { originalname: 'page.html', mimetype: 'text/html', buffer: Buffer.from('<html>') },
    { originalname: 'page.svg', mimetype: 'image/svg+xml', buffer: Buffer.from('<svg>') },
    { originalname: 'fake.png', mimetype: 'image/png', buffer: Buffer.from('<html>') },
  ])('rejects active or disguised uploads: $originalname', async file => {
    await expect(controller.uploadFile({ ...file, size: file.buffer.length })).rejects.toThrow(BadRequestException);
  });
  it('forces PDF download even via the legacy preview route', async () => {
    const name = await put('.pdf', Buffer.from('%PDF-1.7'));
    const res = response();
    await controller.servePublicFile(name, admin, res as unknown as Response);
    expect(res.download).toHaveBeenCalledWith(expect.stringContaining(name), name);
    expect(res.sendFile).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
  });
  it('allows a supplier to preview their own image', async () => {
    const name = await put('.png', Buffer.from('89504e470d0a1a0a', 'hex'));
    productFind.mockResolvedValue([{ imagePath: name }]);
    const res = response();
    await controller.servePublicFile(name, supplier, res as unknown as Response);
    expect(productFind).toHaveBeenCalledWith(expect.objectContaining({ where: { supplierId: 7 } }));
    expect(res.sendFile).toHaveBeenCalledWith(expect.stringContaining(name));
    expect(res.type).toHaveBeenCalledWith('image/png');
  });
  it('denies unrelated documents to a supplier on both routes', async () => {
    const res = response() as unknown as Response;
    await expect(controller.downloadFile('other.pdf', supplier, res)).rejects.toThrow(ForbiddenException);
    await expect(controller.servePublicFile('other.pdf', supplier, res)).rejects.toThrow(ForbiddenException);
  });
  it.each(['../etc/passwd', 'a b.pdf', '..', 'active.html'])('rejects unsafe filename %s', async name => {
    await expect(controller.downloadFile(name, admin, response() as unknown as Response)).rejects.toThrow(BadRequestException);
  });
  it('rejects legacy files disguised as images', async () => {
    const name = await put('.png', Buffer.from('<html>'));
    await expect(controller.servePublicFile(name, admin, response() as unknown as Response)).rejects.toThrow(BadRequestException);
  });
  it('returns not found for missing files', async () => {
    await expect(controller.downloadFile(randomUUID() + '.pdf', admin, response() as unknown as Response)).rejects.toThrow(NotFoundException);
  });
});
