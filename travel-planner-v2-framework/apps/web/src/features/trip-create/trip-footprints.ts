import type { TripFootprintsOverview, TripFootprintsSyncResult } from '@travel/shared';

/** 打开“足迹”标签的窗口事件；由 AppShell 监听并切换底部导航。 */
export const OPEN_FOOTPRINTS_EVENT = 'travel:open-footprints';

/** 按钮旁的小字；没有站点时不显示。 */
export function footprintProgress(overview: TripFootprintsOverview | null): string {
  if (!overview || overview.total === 0) return '';
  return `已关联 ${overview.linked}/${overview.total}`;
}

/** 还有没关联的站点时，按钮使用主动文案；全部关联后改为结果文案。 */
export function footprintActionLabel(overview: TripFootprintsOverview | null): string {
  if (overview && overview.total > 0 && overview.linked === overview.total) {
    return '已关联全部足迹';
  }
  return '关联到足迹';
}

/**
 * 把同步结果翻译成给用户看的句子。
 * 顺序固定：新建 → 认领已有 → 此前已关联 → 未到日期 → 资料缺失。
 */
export function syncSummary(result: TripFootprintsSyncResult): string[] {
  const lines: string[] = [];
  if (result.created > 0) lines.push(`已生成 ${result.created} 条足迹`);
  if (result.linkedExisting > 0)
    lines.push(`关联了已有足迹 ${result.linkedExisting} 条，未重复创建`);
  if (result.alreadyLinked > 0) lines.push(`此前已关联 ${result.alreadyLinked} 条`);
  if (result.future > 0) lines.push(`还有 ${result.future} 站未到日期，结束后可再次同步`);
  if (result.missing > 0) lines.push(`有 ${result.missing} 站景点资料缺失，已跳过`);
  if (lines.length === 0) lines.push('这个行程的足迹已经关联过了');
  return lines;
}
