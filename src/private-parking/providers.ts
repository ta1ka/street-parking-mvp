import type { LngLat } from '../types';
import { normalizeLot } from './normalize';
import type { PrivateParkingLot, PrivateParkingProvider, ProviderResult } from './types';

/** 初版の既定: 許諾済みAPIが無いので何も取得しない */
export class DisabledProvider implements PrivateParkingProvider {
  readonly id = 'disabled';
  async search(): Promise<ProviderResult> { return { status: 'disabled' }; }
}

/**
 * 自前サーバーのプロキシ（server/private-parking-proxy.example.mjs）を呼ぶ。
 * APIキーはサーバー側の環境変数にだけ置き、ブラウザには渡さない。
 * 有効化: .env に VITE_PRIVATE_PARKING_ENDPOINT=/api/private-parking
 */
export class HttpProxyProvider implements PrivateParkingProvider {
  readonly id = 'http-proxy';
  constructor(private endpoint: string) {}
  async search(point: LngLat, radiusM: number, signal?: AbortSignal): Promise<ProviderResult> {
    const fetchedAt = new Date().toISOString();
    try {
      const u = new URL(this.endpoint, location.href);
      u.searchParams.set('lat', point[1].toFixed(5));
      u.searchParams.set('lng', point[0].toFixed(5));
      u.searchParams.set('radius', String(Math.round(radiusM)));
      const res = await fetch(u, { signal });
      if (!res.ok) return { status: 'error', message: `HTTP ${res.status}`, fetchedAt };
      const body = (await res.json()) as { lots?: PrivateParkingLot[] };
      if (!Array.isArray(body.lots)) return { status: 'error', message: '応答形式が不正', fetchedAt };
      const now = new Date();
      return { status: 'ok', lots: body.lots.map(l => normalizeLot(l, now)), fetchedAt };
    } catch (e) {
      return { status: 'error', message: e instanceof Error ? e.message : String(e), fetchedAt };
    }
  }
}

export function createProvider(): PrivateParkingProvider {
  const ep = import.meta.env.VITE_PRIVATE_PARKING_ENDPOINT as string | undefined;
  return ep ? new HttpProxyProvider(ep) : new DisabledProvider();
}
