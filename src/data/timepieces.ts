export type Complication = 'Chronograph' | 'Tourbillon' | 'Dress' | 'GMT';
export type CaseMaterial = '18k Rose Gold' | 'Grade 5 Titanium' | 'Platinum 950';

export interface Timepiece {
  ref: string;
  name: string;
  complication: Complication;
  material: CaseMaterial;
  caliber: string;
  powerReserveHours: number;
  diameterMm: number;
  priceChf: string;
  edition: string;
  dialTone: string;
  handAccent: string;
  story: string;
}

export const maisonMeta = {
  brand: 'Maison Aurum',
  tagline: 'Independent Horology & Editorial Objects',
  description:
    'Maison Aurum crafts small-batch mechanical timepieces in Geneva, uniting architectural dial geometry with hand-finished calibers.',
  city: 'Rue du Rhone, Geneva',
  email: 'concierge@maisonaurum.example',
};

export const timepieces: Timepiece[] = [
  {
    ref: 'AU-01',
    name: 'Souverain Monopusher',
    complication: 'Chronograph',
    material: '18k Rose Gold',
    caliber: 'Caliber MA-11',
    powerReserveHours: 72,
    diameterMm: 39,
    priceChf: 'CHF 42,500',
    edition: '25 Pieces',
    dialTone: '#171A21',
    handAccent: '#D4B06A',
    story: 'Column-wheel monopusher chronograph with sector dial and bevelled rose gold indices.',
  },
  {
    ref: 'AU-02',
    name: 'Helios Flying Tourbillon',
    complication: 'Tourbillon',
    material: 'Platinum 950',
    caliber: 'Caliber MA-09T',
    powerReserveHours: 84,
    diameterMm: 40,
    priceChf: 'CHF 88,000',
    edition: '10 Pieces',
    dialTone: '#11161D',
    handAccent: '#EAE6DD',
    story: 'One-minute flying tourbillon suspended beneath an openworked bridge in frosted platinum.',
  },
  {
    ref: 'AU-03',
    name: 'Nocturne Extra-Thin',
    complication: 'Dress',
    material: '18k Rose Gold',
    caliber: 'Caliber MA-04',
    powerReserveHours: 65,
    diameterMm: 37,
    priceChf: 'CHF 28,900',
    edition: '40 Pieces',
    dialTone: '#F4EFE4',
    handAccent: '#7A5E34',
    story: 'Grand feu ivory enamel dial framed by a 6.4 mm stepped rose gold case.',
  },
  {
    ref: 'AU-04',
    name: 'Meridian Dual-Time',
    complication: 'GMT',
    material: 'Grade 5 Titanium',
    caliber: 'Caliber MA-22G',
    powerReserveHours: 70,
    diameterMm: 40,
    priceChf: 'CHF 34,200',
    edition: '30 Pieces',
    dialTone: '#1E242B',
    handAccent: '#B89758',
    story: 'Independent jumping local-hour hand with day-night aperture for transcontinental travel.',
  },
  {
    ref: 'AU-05',
    name: 'Aethelgard Regulator',
    complication: 'Dress',
    material: 'Platinum 950',
    caliber: 'Caliber MA-07R',
    powerReserveHours: 68,
    diameterMm: 38,
    priceChf: 'CHF 36,400',
    edition: '18 Pieces',
    dialTone: '#252320',
    handAccent: '#C9A86A',
    story: 'Coaxial regulator layout inspired by 19th-century observatory precision clocks.',
  },
  {
    ref: 'AU-06',
    name: 'Veloce Split-Seconds',
    complication: 'Chronograph',
    material: 'Grade 5 Titanium',
    caliber: 'Caliber MA-14R',
    powerReserveHours: 76,
    diameterMm: 41,
    priceChf: 'CHF 56,000',
    edition: '15 Pieces',
    dialTone: '#14191F',
    handAccent: '#D8A657',
    story: 'Rattrapante chronograph in micro-blasted titanium with twin sapphire caseback.',
  },
];
