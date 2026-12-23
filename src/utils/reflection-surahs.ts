import { SURAH_VERSE_COUNTS, type ReflectionLanguage } from './reflection-metadata.ts';

// Conventional chapter names for navigation only. No verse text or translation.
// https://quran.com/tr/surahs and https://quran.com/surahs
const NAMES = [
  ['Fâtiha', 'Al-Fatihah'], ['Bakara', 'Al-Baqarah'], ['Âl-i İmrân', "Ali 'Imran"], ['Nisâ', 'An-Nisa'],
  ['Mâide', "Al-Ma'idah"], ["En'âm", "Al-An'am"], ["A'râf", "Al-A'raf"], ['Enfâl', 'Al-Anfal'],
  ['Tevbe', 'At-Tawbah'], ['Yûnus', 'Yunus'], ['Hûd', 'Hud'], ['Yûsuf', 'Yusuf'],
  ["Ra'd", "Ar-Ra'd"], ['İbrâhîm', 'Ibrahim'], ['Hicr', 'Al-Hijr'], ['Nahl', 'An-Nahl'],
  ['İsrâ', 'Al-Isra'], ['Kehf', 'Al-Kahf'], ['Meryem', 'Maryam'], ['Tâhâ', 'Taha'],
  ['Enbiyâ', 'Al-Anbiya'], ['Hac', 'Al-Hajj'], ["Mü'minûn", "Al-Mu'minun"], ['Nûr', 'An-Nur'],
  ['Furkân', 'Al-Furqan'], ['Şuarâ', "Ash-Shu'ara"], ['Neml', 'An-Naml'], ['Kasas', 'Al-Qasas'],
  ['Ankebût', "Al-'Ankabut"], ['Rûm', 'Ar-Rum'], ['Lokmân', 'Luqman'], ['Secde', 'As-Sajdah'],
  ['Ahzâb', 'Al-Ahzab'], ["Sebe'", 'Saba'], ['Fâtır', 'Fatir'], ['Yâsîn', 'Ya-Sin'],
  ['Sâffât', 'As-Saffat'], ['Sâd', 'Sad'], ['Zümer', 'Az-Zumar'], ["Mü'min / Gâfir", 'Ghafir'],
  ['Fussilet', 'Fussilat'], ['Şûrâ', 'Ash-Shuraa'], ['Zuhruf', 'Az-Zukhruf'], ['Duhân', 'Ad-Dukhan'],
  ['Câsiye', 'Al-Jathiyah'], ['Ahkâf', 'Al-Ahqaf'], ['Muhammed', 'Muhammad'], ['Fetih', 'Al-Fath'],
  ['Hucurât', 'Al-Hujurat'], ['Kâf', 'Qaf'], ['Zâriyât', 'Adh-Dhariyat'], ['Tûr', 'At-Tur'],
  ['Necm', 'An-Najm'], ['Kamer', 'Al-Qamar'], ['Rahmân', 'Ar-Rahman'], ['Vâkıa', "Al-Waqi'ah"],
  ['Hadîd', 'Al-Hadid'], ['Mücâdele', 'Al-Mujadila'], ['Haşr', 'Al-Hashr'], ['Mümtehine', 'Al-Mumtahanah'],
  ['Saf', 'As-Saff'], ['Cuma', "Al-Jumu'ah"], ['Münâfikûn', 'Al-Munafiqun'], ['Tegâbün', 'At-Taghabun'],
  ['Talâk', 'At-Talaq'], ['Tahrîm', 'At-Tahrim'], ['Mülk', 'Al-Mulk'], ['Kalem', 'Al-Qalam'],
  ['Hâkka', 'Al-Haqqah'], ['Meâric', "Al-Ma'arij"], ['Nûh', 'Nuh'], ['Cin', 'Al-Jinn'],
  ['Müzzemmil', 'Al-Muzzammil'], ['Müddessir', 'Al-Muddaththir'], ['Kıyâme', 'Al-Qiyamah'], ['İnsân', 'Al-Insan'],
  ['Mürselât', 'Al-Mursalat'], ['Nebe', 'An-Naba'], ['Nâziât', "An-Nazi'at"], ['Abese', "'Abasa"],
  ['Tekvîr', 'At-Takwir'], ['İnfitâr', 'Al-Infitar'], ['Mutaffifîn', 'Al-Mutaffifin'], ['İnşikâk', 'Al-Inshiqaq'],
  ['Bürûc', 'Al-Buruj'], ['Târık', 'At-Tariq'], ["A'lâ", "Al-A'la"], ['Gâşiye', 'Al-Ghashiyah'],
  ['Fecr', 'Al-Fajr'], ['Beled', 'Al-Balad'], ['Şems', 'Ash-Shams'], ['Leyl', 'Al-Layl'],
  ['Duhâ', 'Ad-Duha'], ['İnşirâh', 'Ash-Sharh'], ['Tîn', 'At-Tin'], ['Alak', "Al-'Alaq"],
  ['Kadir', 'Al-Qadr'], ['Beyyine', 'Al-Bayyinah'], ['Zilzâl', 'Az-Zalzalah'], ['Âdiyât', "Al-'Adiyat"],
  ['Kâria', "Al-Qari'ah"], ['Tekâsür', 'At-Takathur'], ['Asr', "Al-'Asr"], ['Hümeze', 'Al-Humazah'],
  ['Fîl', 'Al-Fil'], ['Kureyş', 'Quraysh'], ['Mâûn', "Al-Ma'un"], ['Kevser', 'Al-Kawthar'],
  ['Kâfirûn', 'Al-Kafirun'], ['Nasr', 'An-Nasr'], ['Tebbet / Mesed', 'Al-Masad'], ['İhlâs', 'Al-Ikhlas'],
  ['Felak', 'Al-Falaq'], ['Nâs', 'An-Nas'],
] as const;

export const REFLECTION_SURAHS = NAMES.map(([tr, en], index) => ({
  number: index + 1, tr, en, verseCount: SURAH_VERSE_COUNTS[index],
}));

// Names are transliterations, not a translation of the Quran or a ruling on numbering.
export function foldSurahName(value: string): string {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replaceAll('ı', 'i').replace(/[^a-z0-9]/g, '');
}

const EXTRA_ALIASES: Record<number, string[]> = {
  3: ['Ali Imran', 'Al Imran', 'Aliimran'], 9: ['Tövbe', 'Tawba', 'Berae'],
  17: ['Beni İsrail'], 40: ['Mumin', 'Gafir', 'Al-Mumin'], 76: ['Dehr'],
  94: ['Şerh', 'Inshirah', 'Al-Inshirah'], 111: ['Leheb', 'Al-Lahab'],
};
export function findSurahByName(value: string, _lang: ReflectionLanguage): number | undefined {
  const key = foldSurahName(value);
  if (!key) return undefined;
  const matches = REFLECTION_SURAHS.filter((surah) => {
    const names = [...surah.tr.split(' / '), surah.en,
      surah.en.replace(/^[a-z]+-/i, (prefix) => /^(al|an|ar|as|at|ad|ash|az|adh)-$/i.test(prefix) ? '' : prefix),
      ...(EXTRA_ALIASES[surah.number] ?? [])];
    return names.some((name) => foldSurahName(name) === key);
  });
  return matches.length === 1 ? matches[0].number : undefined;
}
