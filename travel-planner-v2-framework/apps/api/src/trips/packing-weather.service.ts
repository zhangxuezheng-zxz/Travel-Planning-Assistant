import { Injectable } from '@nestjs/common';
import type { PackingWeather, PackingWeatherDay } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { ConfigService } from '../config/config.service';
import { sameActivityCity } from './trip-activities.service';

@Injectable()
export class PackingWeatherService {
  private readonly cache = new Map<string, { until: number; value: Promise<PackingWeather> }>();
  constructor(private readonly config: ConfigService) {}
  async forecast(
    adcode: string,
    start: string | null,
    end: string | null,
    now = new Date(),
  ): Promise<PackingWeather> {
    const empty = (status: PackingWeather['status'], message: string): PackingWeather => ({
      status,
      message,
      source: null,
      checkedAt: null,
      reportTime: null,
      days: [],
    });
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const last = new Date(Date.parse(today) + 2 * 86400000).toISOString().slice(0, 10);
    if (!start || !end || start > last || end < today)
      return empty(
        'out_of_range',
        '出行日期不在当前短期预报范围，先根据行程月份与活动准备，临近出发时再更新。',
      );
    const key = this.config.values.amapWebServiceKey;
    if (!key) return empty('not_configured', '天气服务尚未配置，以下建议未使用天气预报。');
    const cacheKey = adcode + ':' + today;
    let cached = this.cache.get(cacheKey);
    if (!cached || cached.until <= now.getTime()) {
      if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
      const value = this.fetchForecast(adcode, key, today, last);
      cached = { until: now.getTime() + 5 * 60000, value };
      this.cache.set(cacheKey, cached);
    }
    const response = await cached.value;
    const days = response.days.filter((day) => start <= day.date && day.date <= end);
    if (response.status !== 'available') return response;
    if (!days.length)
      return empty('out_of_range', '天气服务暂未返回出行日期的预报，不据此推断出行天气。');
    return {
      ...response,
      days,
      message: `天气仅覆盖 ${days.map((day) => day.date).join('、')}，其余日期请临近出发再查看。`,
    };
  }
  private async fetchForecast(
    adcode: string,
    key: string,
    today: string,
    last: string,
  ): Promise<PackingWeather> {
    try {
      const url = new URL('https://restapi.amap.com/v3/weather/weatherInfo');
      url.searchParams.set('key', key);
      url.searchParams.set('city', adcode);
      url.searchParams.set('extensions', 'all');
      url.searchParams.set('output', 'JSON');
      const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!response.ok) throw Error('provider unavailable');
      const body = (await response.json()) as {
        status?: string;
        forecasts?: { adcode?: string; reporttime?: string; casts?: Record<string, unknown>[] }[];
      };
      if (body.status !== '1') throw Error('provider rejected');
      const forecast = body.forecasts?.find((item) =>
        sameActivityCity(adcode, item.adcode ?? null),
      );
      if (!forecast || !Array.isArray(forecast.casts)) throw Error('missing forecast');
      const report = typeof forecast.reporttime === 'string' ? forecast.reporttime : '';
      const reportStamp = Date.parse(report.replace(' ', 'T') + '+08:00');
      if (!Number.isFinite(reportStamp) || Math.abs(Date.now() - reportStamp) > 36 * 3600000)
        throw Error('stale forecast');
      const days: PackingWeatherDay[] = [];
      for (const cast of forecast.casts) {
        if (
          typeof cast.date !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(cast.date) ||
          cast.date < today ||
          cast.date > last
        )
          continue;
        if (
          typeof cast.dayweather !== 'string' ||
          !cast.dayweather ||
          typeof cast.nightweather !== 'string' ||
          !cast.nightweather
        )
          continue;
        if (
          !['string', 'number'].includes(typeof cast.daytemp) ||
          !['string', 'number'].includes(typeof cast.nighttemp) ||
          String(cast.daytemp).trim() === '' ||
          String(cast.nighttemp).trim() === ''
        )
          continue;
        const high = Number(cast.daytemp),
          low = Number(cast.nighttemp);
        if (!Number.isFinite(high) || !Number.isFinite(low) || low > high || low < -70 || high > 65)
          continue;
        days.push({
          date: cast.date,
          dayWeather: cast.dayweather.slice(0, 30),
          nightWeather: cast.nightweather.slice(0, 30),
          high,
          low,
        });
      }
      if (!days.length) throw Error('invalid weather');
      return {
        status: 'available',
        source: 'amap',
        checkedAt: new Date().toISOString(),
        reportTime: report,
        days,
        message: '',
      };
    } catch {
      return {
        status: 'unavailable',
        source: null,
        checkedAt: null,
        reportTime: null,
        days: [],
        message: '天气查询暂不可用，以下建议未使用天气预报，可稍后更新。',
      };
    }
  }
}
