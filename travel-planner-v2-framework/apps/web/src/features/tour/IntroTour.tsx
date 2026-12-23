import { useState } from 'react';
import type { ShellTab } from '../shell/AppShell';
import TourOverlay from './TourOverlay';

export type LocationStatus = 'idle' | 'pending' | 'found' | 'failed';
export const introTabs: ShellTab[] = ['home', 'home', 'trips', 'footprints', 'profile'];
const steps = [
  [
    '.explore-chat',
    '和 AI 聊行程',
    '在下方提问，比如「带爸妈去北京玩两天，怎么安排能少走路？」',
    '向 AI 提问',
  ],
  ['[data-tour="locate"]', '附近推荐', '点「定位当前位置」，\n查找附近的景点、美食和住宿。', ''],
  ['[data-tour="create"]', '新建行程', '选择目的地、日期和景点，生成每天的游览路线。', '新建行程'],
  ['.memory-compose', '记录足迹', '点「写回忆」，选中去过的地点，添加照片和文字。', '写回忆'],
  [
    '[data-tour="help"]',
    '重看引导',
    '在「我的」里打开「使用帮助」，可重看新手引导或行程引导。',
    '打开使用帮助',
  ],
];

export default function IntroTour({
  index,
  location,
  move,
  finish,
}: {
  index: number;
  location: LocationStatus;
  move: (index: number) => void;
  finish: (stay: boolean) => void;
}) {
  const [manual, setManual] = useState(false);
  const [control, setControl] = useState<HTMLElement | null>(null);
  let [target, title, text, tryLabel] = steps[index];
  const locating = index === 1;
  const fallback = manual || location === 'failed';
  if (locating) {
    if (fallback) {
      target = '.explore-city-picker';
      title = '按城市查找';
      text = '无法定位或不想授权时，输入城市名查看当地推荐。';
      tryLabel = '搜索城市';
    } else if (location === 'pending') {
      title = '正在定位';
      text = '定位完成后会显示附近推荐。也可以点「下一步」继续。';
    } else if (location === 'found') {
      target = '.explore-filters';
      title = '筛选附近的地点';
      text = '按景点、美食或住宿筛选，查看各地点与你的距离。';
    }
  }
  const start = () => {
    if (!control?.isConnected) return;
    finish(true);
    requestAnimationFrame(() => {
      const input = control.querySelector('input');
      if (input) input.focus();
      else control.click();
    });
  };
  const extra =
    control && tryLabel
      ? { label: '结束引导，' + tryLabel, run: start }
      : locating && location !== 'found'
        ? {
            label: fallback ? '重新定位' : '无法定位？',
            run: () => {
              setControl(null);
              if (fallback) {
                setManual(false);
                document.querySelector<HTMLButtonElement>('[data-tour="locate"]')?.click();
              } else setManual(true);
            },
          }
        : undefined;
  return (
    <TourOverlay
      step={index + 1}
      title={title}
      text={text}
      target={target}
      actions={
        locating && !fallback && location !== 'idle'
          ? location === 'found'
            ? '.explore-filters button'
            : undefined
          : target
      }
      onPress={(node) => {
        if (locating && !fallback) node.click();
        else setControl(node);
      }}
      extra={extra}
      onNext={() => (index === 4 ? finish(false) : move(index + 1))}
      nextLabel={index === 4 ? '查看我的行程' : undefined}
      onBack={index ? () => move(index - 1) : undefined}
      onSkip={() => finish(false)}
    />
  );
}
