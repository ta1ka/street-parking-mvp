export type LngLat = [number, number];

/** public/data/segments.geojson の properties（scripts/build-data.mjs が生成） */
export interface SegmentProps {
  id: number;
  hoursText: string | null;
  hours: [number, number] | null; // [開始分, 終了分]（日本時間）。解釈不能なら null
  limitMin: number | null;
  feeYen: number | null;
  r1Text: string | null;
  r1: 'NONE' | 'SUN_HOL' | 'SAT_SUN_HOL' | 'UNKNOWN';
  r2Text: string | null;
  r2: 'NONE' | 'JAN1_3' | 'UNKNOWN';
  kind: string | null;
  car: boolean | null;
  cargo: boolean | null;
  moto: boolean | null;
  permitOnly: boolean | null;
}

export interface SegmentFeature {
  type: 'Feature';
  id: number;
  properties: SegmentProps;
  geometry: { type: 'MultiLineString'; coordinates: LngLat[][] };
}

export interface HolidayData {
  dates: string[]; // YYYY-MM-DD
  coverage: { from: string; to: string } | null;
}

export interface DataMeta {
  dataset: 'official' | 'demo';
  builtAt: string;
  source: {
    name: string; publisher: string; downloadPage: string; guidePage: string; usagePage: string;
    suspensionPage: string; license: string; licenseUrl: string; sourceUpdated: string | null;
    geojsonName: string | null; fetchedAt: string | null;
  };
  processing: string[];
  counts: { segments: number; csvRows: number; unknownRules: number };
  holidays: { coverage: { from: string; to: string } | null; source: { name: string; url: string } | null };
  warnings: string[];
  notes: string[];
}
