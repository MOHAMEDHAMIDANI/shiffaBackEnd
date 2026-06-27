export interface Wilaya {
  id: number;
  code: string;
  name: string;
  ar_name: string;
  latitude: number;
  longitude: number;
}

export const wilayas: Wilaya[] = [
  {
    id: 1,
    code: '01',
    name: 'Adrar',
    ar_name: 'أدرار',
    latitude: 27.8742,
    longitude: -0.2939,
  },
  {
    id: 2,
    code: '02',
    name: 'Chlef',
    ar_name: 'الشلف',
    latitude: 36.165,
    longitude: 1.334,
  },
  {
    id: 3,
    code: '03',
    name: 'Laghouat',
    ar_name: 'الأغواط',
    latitude: 33.8,
    longitude: 2.865,
  },
  {
    id: 4,
    code: '04',
    name: 'Oum El Bouaghi',
    ar_name: 'أم البواقي',
    latitude: 35.8826,
    longitude: 7.1108,
  },
  {
    id: 5,
    code: '05',
    name: 'Batna',
    ar_name: 'باتنة',
    latitude: 35.5569,
    longitude: 6.1743,
  },
  {
    id: 6,
    code: '06',
    name: 'Béjaïa',
    ar_name: 'بجاية',
    latitude: 36.7509,
    longitude: 5.0567,
  },
  {
    id: 7,
    code: '07',
    name: 'Biskra',
    ar_name: 'بسكرة',
    latitude: 34.8484,
    longitude: 5.7279,
  },
  {
    id: 8,
    code: '08',
    name: 'Béchar',
    ar_name: 'بشار',
    latitude: 31.6167,
    longitude: -2.2167,
  },
  {
    id: 9,
    code: '09',
    name: 'Blida',
    ar_name: 'البليدة',
    latitude: 36.4686,
    longitude: 2.8277,
  },
  {
    id: 10,
    code: '10',
    name: 'Bouira',
    ar_name: 'البويرة',
    latitude: 36.3736,
    longitude: 3.9006,
  },
  {
    id: 11,
    code: '11',
    name: 'Tamanrasset',
    ar_name: 'تمنراست',
    latitude: 22.785,
    longitude: 5.5228,
  },
  {
    id: 12,
    code: '12',
    name: 'Tébessa',
    ar_name: 'تبسة',
    latitude: 35.4017,
    longitude: 8.1247,
  },
  {
    id: 13,
    code: '13',
    name: 'Tlemcen',
    ar_name: 'تلمسان',
    latitude: 34.8828,
    longitude: -1.315,
  },
  {
    id: 14,
    code: '14',
    name: 'Tiaret',
    ar_name: 'تيارت',
    latitude: 35.3711,
    longitude: 1.3172,
  },
  {
    id: 15,
    code: '15',
    name: 'Tizi Ouzou',
    ar_name: 'تيزي وزو',
    latitude: 36.7117,
    longitude: 4.0453,
  },
  {
    id: 16,
    code: '16',
    name: 'Algiers',
    ar_name: 'الجزائر',
    latitude: 36.7538,
    longitude: 3.0588,
  },
  {
    id: 17,
    code: '17',
    name: 'Djelfa',
    ar_name: 'الجلفة',
    latitude: 34.67,
    longitude: 3.25,
  },
  {
    id: 18,
    code: '18',
    name: 'Jijel',
    ar_name: 'جيجل',
    latitude: 36.8211,
    longitude: 5.7664,
  },
  {
    id: 19,
    code: '19',
    name: 'Sétif',
    ar_name: 'سطيف',
    latitude: 36.1898,
    longitude: 5.4108,
  },
  {
    id: 20,
    code: '20',
    name: 'Saïda',
    ar_name: 'سعيدة',
    latitude: 34.8415,
    longitude: 0.1456,
  },
  {
    id: 21,
    code: '21',
    name: 'Skikda',
    ar_name: 'سكيكدة',
    latitude: 36.8764,
    longitude: 6.9061,
  },
  {
    id: 22,
    code: '22',
    name: 'Sidi Bel Abbès',
    ar_name: 'سيدي بلعباس',
    latitude: 35.1903,
    longitude: -0.6308,
  },
  {
    id: 23,
    code: '23',
    name: 'Annaba',
    ar_name: 'عنابة',
    latitude: 36.9009,
    longitude: 7.7653,
  },
  {
    id: 24,
    code: '24',
    name: 'Guelma',
    ar_name: 'قالمة',
    latitude: 36.4628,
    longitude: 7.4261,
  },
  {
    id: 25,
    code: '25',
    name: 'Constantine',
    ar_name: 'قسنطينة',
    latitude: 36.365,
    longitude: 6.6147,
  },
  {
    id: 26,
    code: '26',
    name: 'Médéa',
    ar_name: 'المدية',
    latitude: 36.2675,
    longitude: 2.75,
  },
  {
    id: 27,
    code: '27',
    name: 'Mostaganem',
    ar_name: 'مستغانم',
    latitude: 35.9311,
    longitude: 0.0892,
  },
  {
    id: 28,
    code: '28',
    name: "M'Sila",
    ar_name: 'المسيلة',
    latitude: 35.7057,
    longitude: 4.5422,
  },
  {
    id: 29,
    code: '29',
    name: 'Mascara',
    ar_name: 'معسكر',
    latitude: 35.3979,
    longitude: 0.1403,
  },
  {
    id: 30,
    code: '30',
    name: 'Ouargla',
    ar_name: 'ورقلة',
    latitude: 31.9497,
    longitude: 5.3252,
  },
  {
    id: 31,
    code: '31',
    name: 'Oran',
    ar_name: 'وهران',
    latitude: 35.6969,
    longitude: -0.6331,
  },
  {
    id: 32,
    code: '32',
    name: 'El Bayadh',
    ar_name: 'البيض',
    latitude: 33.6833,
    longitude: 1.0167,
  },
  {
    id: 33,
    code: '33',
    name: 'Illizi',
    ar_name: 'إليزي',
    latitude: 26.5083,
    longitude: 8.4833,
  },
  {
    id: 34,
    code: '34',
    name: 'Bordj Bou Arreridj',
    ar_name: 'برج بوعريريج',
    latitude: 36.0733,
    longitude: 4.7628,
  },
  {
    id: 35,
    code: '35',
    name: 'Boumerdès',
    ar_name: 'بومرداس',
    latitude: 36.7636,
    longitude: 3.4722,
  },
  {
    id: 36,
    code: '36',
    name: 'El Tarf',
    ar_name: 'الطارف',
    latitude: 36.7672,
    longitude: 8.3137,
  },
  {
    id: 37,
    code: '37',
    name: 'Tindouf',
    ar_name: 'تندوف',
    latitude: 27.6742,
    longitude: -8.1478,
  },
  {
    id: 38,
    code: '38',
    name: 'Tissemsilt',
    ar_name: 'تيسمسيلت',
    latitude: 35.6072,
    longitude: 1.8108,
  },
  {
    id: 39,
    code: '39',
    name: 'El Oued',
    ar_name: 'الوادي',
    latitude: 33.3681,
    longitude: 6.8673,
  },
  {
    id: 40,
    code: '40',
    name: 'Khenchela',
    ar_name: 'خنشلة',
    latitude: 35.4264,
    longitude: 7.1425,
  },
  {
    id: 41,
    code: '41',
    name: 'Souk Ahras',
    ar_name: 'سوق أهراس',
    latitude: 36.2864,
    longitude: 7.9511,
  },
  {
    id: 42,
    code: '42',
    name: 'Tipaza',
    ar_name: 'تيبازة',
    latitude: 36.5897,
    longitude: 2.4483,
  },
  {
    id: 43,
    code: '43',
    name: 'Mila',
    ar_name: 'ميلة',
    latitude: 36.4508,
    longitude: 6.2644,
  },
  {
    id: 44,
    code: '44',
    name: 'Aïn Defla',
    ar_name: 'عين الدفلى',
    latitude: 36.264,
    longitude: 1.968,
  },
  {
    id: 45,
    code: '45',
    name: 'Naâma',
    ar_name: 'النعامة',
    latitude: 33.2667,
    longitude: -0.3167,
  },
  {
    id: 46,
    code: '46',
    name: 'Aïn Témouchent',
    ar_name: 'عين تموشنت',
    latitude: 35.2972,
    longitude: -1.1403,
  },
  {
    id: 47,
    code: '47',
    name: 'Ghardaïa',
    ar_name: 'غرداية',
    latitude: 32.49,
    longitude: 3.6733,
  },
  {
    id: 48,
    code: '48',
    name: 'Relizane',
    ar_name: 'غليزان',
    latitude: 35.7375,
    longitude: 0.5561,
  },
  {
    id: 49,
    code: '49',
    name: "El M'Ghair",
    ar_name: 'المغير',
    latitude: 33.95,
    longitude: 5.9333,
  },
  {
    id: 50,
    code: '50',
    name: 'El Meniaa',
    ar_name: 'المنيعة',
    latitude: 30.5833,
    longitude: 2.8833,
  },
  {
    id: 51,
    code: '51',
    name: 'Ouled Djellal',
    ar_name: 'أولاد جلال',
    latitude: 34.4333,
    longitude: 5.0667,
  },
  {
    id: 52,
    code: '52',
    name: 'Bordj Badji Mokhtar',
    ar_name: 'برج باجي مختار',
    latitude: 21.325,
    longitude: 0.95,
  },
  {
    id: 53,
    code: '53',
    name: 'Béni Abbès',
    ar_name: 'بني عباس',
    latitude: 30.1333,
    longitude: -2.1667,
  },
  {
    id: 54,
    code: '54',
    name: 'Timimoun',
    ar_name: 'تيميمون',
    latitude: 29.2639,
    longitude: 0.2306,
  },
  {
    id: 55,
    code: '55',
    name: 'Touggourt',
    ar_name: 'تقرت',
    latitude: 33.1,
    longitude: 6.0667,
  },
  {
    id: 56,
    code: '56',
    name: 'Djanet',
    ar_name: 'جانت',
    latitude: 24.5525,
    longitude: 9.4847,
  },
  {
    id: 57,
    code: '57',
    name: 'In Salah',
    ar_name: 'عين صالح',
    latitude: 27.1928,
    longitude: 2.4681,
  },
  {
    id: 58,
    code: '58',
    name: 'In Guezzam',
    ar_name: 'عين قزام',
    latitude: 19.5667,
    longitude: 5.7667,
  },
];

export const wilayaByCode = new Map(wilayas.map((w) => [w.code, w]));
export const wilayaByName = new Map(
  wilayas.map((w) => [w.name.toLowerCase(), w]),
);

export function getWilayaByCode(code: string): Wilaya | undefined {
  if (!code) return undefined;
  return wilayaByCode.get(String(code).padStart(2, '0'));
}

export function getWilayaByName(name: string): Wilaya | undefined {
  if (!name) return undefined;
  return wilayaByName.get(name.toLowerCase());
}

export function findClosestWilaya(
  lat: number,
  lng: number,
): Wilaya | undefined {
  if (lat == null || lng == null) return undefined;
  let best: Wilaya | undefined;
  let bestDist = Infinity;
  for (const w of wilayas) {
    const dLat = (w.latitude - lat) * (Math.PI / 180);
    const dLng = (w.longitude - lng) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat * (Math.PI / 180)) *
        Math.cos(w.latitude * (Math.PI / 180)) *
        Math.sin(dLng / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const dist = 6371 * c;
    if (dist < bestDist) {
      bestDist = dist;
      best = w;
    }
  }
  return best;
}

export default wilayas;
