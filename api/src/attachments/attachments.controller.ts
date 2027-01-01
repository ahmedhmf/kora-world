import {
  Controller,
  Post,
  Get,
  Param,
  UseInterceptors,
  UploadedFile,
  UseGuards,
  Res,
  Req,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { randomUUID } from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import * as express from 'express';
import { DataSource } from 'typeorm';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { Product } from '../products/entities/product.entity';
import { Sample } from '../samples/entities/sample.entity';

interface UploadedFileDto {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

const UPLOAD_DIR = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const imageTypes: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif',
};
const documentTypes: Record<string, string> = {
  '.pdf': 'application/pdf', '.zip': 'application/zip',
  '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function matchesSignature(ext: string, buffer: Buffer): boolean {
  const starts = (hex: string) => buffer.subarray(0, hex.length / 2).toString('hex') === hex;
  switch (ext) {
    case '.jpg': case '.jpeg': return starts('ffd8ff');
    case '.png': return starts('89504e470d0a1a0a');
    case '.gif': return ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'));
    case '.webp': return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    case '.pdf': return starts('255044462d');
    case '.doc': case '.xls': return starts('d0cf11e0a1b11ae1');
    case '.zip': case '.docx': case '.xlsx': return starts('504b0304') || starts('504b0506');
    default: return false;
  }
}

@Controller('attachments')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee', 'accountant', 'supplier')
export class AttachmentsController {
  constructor(private readonly db: DataSource) {}

  @Post('upload')
  @Roles('admin', 'employee', 'accountant')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
  }))
  async uploadFile(@UploadedFile() file: UploadedFileDto) {
    if (!file) throw new BadRequestException('No file uploaded');
    const ext = path.extname(file.originalname).toLowerCase();
    const expected = imageTypes[ext] || documentTypes[ext];
    if (!expected || !matchesSignature(ext, file.buffer)
        || (file.mimetype !== expected && !(!imageTypes[ext] && file.mimetype === 'application/octet-stream'))) {
      throw new BadRequestException('Unsupported or invalid file type');
    }
    const filename = randomUUID() + ext;
    await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), file.buffer, { flag: 'wx' });
    return { name: file.originalname, path: filename };
  }

  @Get('download/:filename')
  downloadFile(
    @Param('filename') filename: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: express.Response,
  ) {
    return this.serveFile(filename, req, res, false);
  }

  @Get('public/:filename')
  servePublicFile(
    @Param('filename') filename: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: express.Response,
  ) {
    return this.serveFile(filename, req, res, true);
  }

  private async serveFile(filename: string, req: AuthenticatedRequest, res: express.Response, preview: boolean) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9.\-_]*$/.test(filename)) {
      throw new BadRequestException('Invalid filename');
    }
    const ext = path.extname(filename).toLowerCase();
    const type = imageTypes[ext] || documentTypes[ext];
    if (!type) throw new BadRequestException('Unsupported file type');

    if (req.user.role === 'supplier') {
      const supplierId = req.user.supplierId;
      if (!Number.isSafeInteger(supplierId) || supplierId! <= 0 ||
          !(await this.canReadSupplierFile(supplierId!, filename))) {
        throw new ForbiddenException('You do not have permission to access this file');
      }
    }

    const filePath = path.join(UPLOAD_DIR, filename);
    const stat = await fs.promises.lstat(filePath).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    if (!stat?.isFile()) throw new NotFoundException('File not found');

    const inline = preview && !!imageTypes[ext];
    if (inline) {
      // Existing files predate upload validation. Verify their image signature too.
      const handle = await fs.promises.open(filePath, 'r');
      try {
        const header = Buffer.alloc(12);
        await handle.read(header, 0, header.length, 0);
        if (!matchesSignature(ext, header)) throw new BadRequestException('Invalid image');
      } finally {
        await handle.close();
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    if (inline) {
      res.type(type);
      res.sendFile(filePath);
    } else {
      res.type('application/octet-stream');
      res.download(filePath, filename);
    }
  }

  private async canReadSupplierFile(supplierId: number, filename: string): Promise<boolean> {
    const products = await this.db.getRepository(Product).find({
      where: { supplierId },
      select: { techPackPath: true, imagePath: true, images: true, graphicLogoPath: true },
    });
    if (products.some(p => p.techPackPath === filename || p.imagePath === filename ||
        p.graphicLogoPath === filename || p.images?.some(image => image.path === filename))) return true;

    const samples = await this.db.getRepository(Sample).find({
      where: { supplierId },
      select: { techPackPath: true, receiptProtocol: true },
    });
    return samples.some(s => s.techPackPath === filename ||
      (Array.isArray(s.receiptProtocol?.defectLog) &&
        s.receiptProtocol.defectLog.some((defect: { photoPath?: string } | null) => defect?.photoPath === filename)));
  }
}
