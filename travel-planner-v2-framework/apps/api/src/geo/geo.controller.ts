import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { GeoService } from './geo.service';

@Controller('geo')
export class GeoController {
  constructor(private readonly geo: GeoService) {}

  @Get('regions/:adcode')
  @Header('Cache-Control', 'public, max-age=86400')
  region(@Param('adcode') adcode: string) {
    if (!/^\d{6}$/.test(adcode)) {
      throw new ApiError('VALIDATION_ERROR', '行政区编码不正确', 400);
    }
    return this.geo.regions(adcode);
  }
}
