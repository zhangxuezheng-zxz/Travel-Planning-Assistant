import { DatabaseService } from '../database/database.service';
import { assertMediaAllowed } from '../users/media-consent';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Patch,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { FootprintEntry } from '@travel/shared' with { 'resolution-mode': 'import' };
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { FootprintsService } from './footprints.service';
import {
  MAX_FOOTPRINT_MEDIA,
  MAX_UPLOAD_BYTES,
  assertUploadTotalSize,
  validateFootprintInput,
  validateFootprintTags,
  validateFootprintUpdate,
  validateUpload,
  type UploadedMedia,
} from './footprints.dto';

@Controller('footprints')
export class FootprintsController {
  constructor(
    private readonly footprints: FootprintsService,
    private readonly database: DatabaseService,
  ) {}

  @Get()
  @UseGuards(AuthGuard)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('year') yearQuery?: string,
    @Query('page') pageQuery?: string,
    @Query('pageSize') pageSizeQuery?: string,
    @Query('tag') tagQuery?: string,
    @Query('tripId') tripIdQuery?: string,
  ) {
    const year = parseOptionalInteger(yearQuery, 'year', 1000, 9999);
    const page = parseOptionalInteger(pageQuery, 'page', 1, Number.MAX_SAFE_INTEGER) ?? 1;
    const pageSize = parseOptionalInteger(pageSizeQuery, 'pageSize', 1, 100) ?? 20;
    if (!Number.isSafeInteger((page - 1) * pageSize)) {
      throw new BadRequestException('page and pageSize exceed the supported range');
    }
    const tag = tagQuery?.trim() || null;
    if (tag && tag.length > 20) throw new BadRequestException('tag must be at most 20 characters');
    const tripId = tripIdQuery?.trim() || null;
    if (
      tripId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tripId)
    ) {
      throw new BadRequestException('tripId must be a UUID');
    }
    return this.footprints.list(
      user.userId,
      year,
      page,
      pageSize,
      tag,
      tripId?.toLowerCase() ?? null,
    );
  }

  @Post()
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FilesInterceptor('files', MAX_FOOTPRINT_MEDIA, {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FOOTPRINT_MEDIA },
    }),
  )
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: Record<string, unknown>,
    @UploadedFiles() files: UploadedMedia[] = [],
  ): Promise<FootprintEntry> {
    const input = validateFootprintInput(body, files.length > 0);
    if (files.length) await assertMediaAllowed(this.database, user.userId);
    assertUploadTotalSize(files);
    const uploads = files.map((file) => validateUpload(file));
    return this.footprints.create(user.userId, input, files, uploads);
  }

  @Get('places/search')
  @UseGuards(AuthGuard)
  async searchPlaces(@Query('keywords') keyword: string) {
    const trimmed = keyword?.trim();
    if (!trimmed || trimmed.length > 80) {
      throw new BadRequestException('keywords must contain 1 to 80 characters');
    }
    return this.footprints.searchPlaces(trimmed);
  }

  @Get('map')
  @UseGuards(AuthGuard)
  async getMapData(
    @CurrentUser() user: AuthenticatedUser,
    @Query('provinceAdcode') provinceAdcode?: string,
    @Query('year') yearQuery?: string,
    @Query('includeLocations') includeLocationsQuery?: string,
  ) {
    if (provinceAdcode && !/^\d{6}$/.test(provinceAdcode)) {
      throw new BadRequestException('provinceAdcode must be a six-digit administrative code');
    }
    const year = parseOptionalInteger(yearQuery, 'year', 1000, 9999);
    const includeLocations = parseBooleanFlag(includeLocationsQuery, 'includeLocations');
    return this.footprints.getMapData(user.userId, provinceAdcode ?? null, year, includeLocations);
  }

  @Get('media/:id')
  @UseGuards(AuthGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  async readMedia(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) mediaId: string,
  ): Promise<StreamableFile> {
    const media = await this.footprints.readMedia(user.userId, mediaId);
    return new StreamableFile(media.bytes, {
      type: media.mimeType,
      disposition: 'inline',
    });
  }

  @Get(':id')
  @UseGuards(AuthGuard)
  async getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) entryId: string,
  ) {
    return this.footprints.getById(user.userId, entryId);
  }

  @Patch(':id/tags')
  @UseGuards(AuthGuard)
  updateTags(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) entryId: string,
    @Body('tags') tags: unknown,
  ) {
    return this.footprints.updateTags(user.userId, entryId, validateFootprintTags(tags));
  }

  @Patch(':id')
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FilesInterceptor('files', MAX_FOOTPRINT_MEDIA, {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FOOTPRINT_MEDIA },
    }),
  )
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) entryId: string,
    @Body() body: Record<string, unknown>,
    @UploadedFiles() files: UploadedMedia[] = [],
  ) {
    const existing = await this.footprints.getById(user.userId, entryId);
    const update = validateFootprintUpdate(body, files.length > 0, existing);
    if (files.length) await assertMediaAllowed(this.database, user.userId);
    assertUploadTotalSize(files);
    const uploads = files.map((file) => validateUpload(file));
    return this.footprints.update(user.userId, entryId, update, files, uploads);
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  async delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) entryId: string,
  ): Promise<void> {
    await this.footprints.delete(user.userId, entryId);
  }
}

function parseOptionalInteger(
  value: string | undefined,
  name: string,
  minimum: number,
  maximum: number,
): number | null {
  if (value === undefined) return null;
  if (!/^\d+$/.test(value)) {
    throw new BadRequestException(`${name} must be an integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new BadRequestException(`${name} is outside the supported range`);
  }
  return parsed;
}

function parseBooleanFlag(value: string | undefined, name: string): boolean {
  if (value === undefined) return false;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new BadRequestException(`${name} must be true or false`);
}
