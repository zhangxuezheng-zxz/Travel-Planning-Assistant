import type { TripStay, TripStayList } from '@travel/shared' with { 'resolution-mode': 'import' };

export function readStays(raw: unknown): TripStayList {
  const state = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const revision =
    Number.isSafeInteger(state.staysRevision) && Number(state.staysRevision) >= 0
      ? Number(state.staysRevision)
      : 0;
  if (Array.isArray(state.stays)) {
    return {
      revision,
      items: state.stays.filter(
        (s): s is TripStay =>
          !!s &&
          typeof s === 'object' &&
          typeof s.id === 'string' &&
          typeof s.name === 'string' &&
          typeof s.address === 'string',
      ),
    };
  }
  const old = state.stay as { name?: string; address?: string } | undefined;
  // 旧住宿文字保留；历史客户端坐标不能直接当作服务端已核验的地点。
  return {
    revision,
    items:
      old && (old.name || old.address)
        ? [
            {
              id: '00000000-0000-4000-8000-000000000001',
              name: old.name ?? '',
              address: old.address ?? '',
              checkInDate: null,
              checkOutDate: null,
              location: null,
            },
          ]
        : [],
  };
}
