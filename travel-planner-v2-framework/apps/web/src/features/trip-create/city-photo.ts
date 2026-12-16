import beijingPhoto from '../../assets/beijing-cover.jpg';
import hangzhouPhoto from '../../assets/hangzhou-cover.jpg';
import credits from './city-credits.json';

const cityCredits: Record<string, string> = credits;
const photos: Record<string, { src: string; title: string; author: string; source: string }> = {
  '110100': {
    src: beijingPhoto,
    title: '景山远眺故宫',
    author: 'Picrazy2',
    source: 'https://commons.wikimedia.org/wiki/File:Forbidden_City,_as_viewed_from_Jingshan.jpg',
  },
  '330100': {
    src: hangzhouPhoto,
    title: '西湖暮色',
    author: 'Yinweichen',
    source: 'https://commons.wikimedia.org/wiki/File:West_Lake_Panorama_at_Dusk.jpg',
  },
};

const municipalities: Record<string, string> = {
  '110000': '110100',
  '120000': '120100',
  '310000': '310100',
  '500000': '500100',
  '810000': '810100',
  '820000': '820100',
};

export function cityPhoto(adcode?: string) {
  if (!adcode || !/^\d{6}$/.test(adcode)) return;
  const code = municipalities[adcode] ?? adcode;
  const photo = photos[code];
  if (photo)
    return {
      src: photo.src,
      credit: `${photo.title} · ${photo.author} / Wikimedia Commons · CC BY-SA 4.0`,
      source: `${photo.source}\n许可 https://creativecommons.org/licenses/by-sa/4.0/`,
    };
  if (!cityCredits[code]) return;
  return {
    src: `${import.meta.env.BASE_URL}city-covers/${code}.webp`,
    credit: cityCredits[code],
    source: `${import.meta.env.BASE_URL}city-covers/sources.json#${code}`,
  };
}
