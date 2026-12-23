import { useContext, useState } from 'react';
import { TourContext } from './TourContext';
import TourOverlay from './TourOverlay';

type Day = { date: string; number: number };
interface Props {
  days: Day[];
  date: string | null;
  toolsOpen: boolean;
  collapsed: boolean;
  pins: number;
  openTools: (open: boolean) => void;
  show: (date: string | null, collapsed: boolean) => void;
}

const tools: Record<string, string> = {
  stay: '记录酒店地址、入住和退房日期，在地图上标出酒店位置。',
  traffic: '查看每段路线的交通方式和预计用时，或用高德地图导航。',
  guide: '输入城市名、景点名或关键词，到小红书搜攻略。',
  footprint: '按行程日期生成足迹。同一天的同一景点不会重复添加。',
  share: '复制每天的景点、时间和住宿安排，发给同行的人。',
  departure: '记录车次和航班，设置购票、值机提醒。',
  packing: '列出要带的物品，装好一件就勾选一件。',
};
const menu = '.trip-map-tools-toggle';
const dates = '.trip-map-dates';
const dateButtons = '.trip-map-dates button';
const adjust = '.trip-sheet-actions button';
const daily = '.trip-order-controls';
const overview = '.trip-detail-agenda';
const pin = '[data-tour="pin"]';

export default function TripTour({
  days,
  date,
  toolsOpen,
  collapsed,
  pins,
  openTools,
  show,
}: Props) {
  const tour = useContext(TourContext);
  const [step, setStep] = useState(1);
  const [tool, setTool] = useState<{ title: string; text: string }>();
  const [editing, setEditing] = useState<HTMLElement>();
  const [mapUnavailable, setMapUnavailable] = useState(false);
  if (!tour?.tripPending) return null;
  const day = days.find((d) => d.date === date) ?? days[1] ?? days[0];
  function go(next: number, picked = day) {
    setMapUnavailable(false);
    openTools(false);
    setTool(undefined);
    setEditing(undefined);
    show(next < 3 ? null : picked.date, next === 1 || next === 5);
    setStep(next);
  }
  function finish() {
    openTools(false);
    show(null, true);
    tour?.finishTrip();
  }
  function choose(el: HTMLElement) {
    if (el.matches('.trip-date-scroll')) {
      el.click();
      return;
    }
    const next = days.find((d) => d.date === el.dataset.tourDay);
    if (next) go(step === 4 ? 4 : 3, next);
    else go(2);
  }
  if (step === 1) {
    const toggle = () => {
      openTools(!toolsOpen);
      setTool(undefined);
    };
    return (
      <TourOverlay
        step={step}
        title={toolsOpen ? (tool?.title ?? '行程工具') : '行程菜单'}
        text={
          toolsOpen
            ? (tool?.text ?? '点右侧图标查看用途。红点表示有待办提醒。')
            : '点右上角的三条横线，\n查路线、搜攻略，管理住宿和行李。'
        }
        target={toolsOpen ? '.trip-tools-rail' : menu}
        currentAction={tool?.title}
        actions={toolsOpen ? menu + ', [data-tour-tool]' : menu}
        onPress={(el) => {
          const id = el.dataset.tourTool;
          if (id) setTool({ title: el.innerText.trim(), text: tools[id] });
          else toggle();
        }}
        nextLabel={toolsOpen ? '下一步 →' : '打开菜单'}
        onBack={toolsOpen ? toggle : undefined}
        onNext={toolsOpen ? () => go(2) : toggle}
        onSkip={finish}
      />
    );
  }
  if (editing) {
    const planning = editing.matches(adjust);
    const adding = !planning && !editing.matches('.trip-order-toggle');
    const action = planning ? '调整规划条件' : adding ? '添加景点或活动' : '调整行程';
    return (
      <TourOverlay
        step={step}
        title={action}
        text={
          planning
            ? '修改出行日期或景点，重新生成整趟行程的路线。'
            : adding
              ? '从景点目录中选择地点，或在第 ' + day.number + ' 天安排用餐、休息等活动。'
              : '调整景点顺序、开始时间和游览时长。保存后生效。'
        }
        target={planning ? adjust : adding ? daily + ' button:first-child' : '.trip-order-toggle'}
        extra={{
          label: '结束引导，' + action,
          run: () => {
            tour.finishTrip();
            requestAnimationFrame(() => {
              if (editing.isConnected) editing.click();
            });
          },
        }}
        onNext={() => setEditing(undefined)}
        nextLabel="返回引导"
        onSkip={finish}
      />
    );
  }
  if (step === 2) {
    const slide = (up: boolean) => show(null, !up);
    return (
      <TourOverlay
        step={step}
        title={collapsed ? '展开每日路线' : '行程总览'}
        text={
          collapsed
            ? '点击或上滑「行程概览」，查看每天的景点和游览顺序。'
            : '在「调整规划条件」里修改日期和景点。'
        }
        target={overview}
        secondary={dates}
        actions={[
          dateButtons,
          '.trip-sheet-handle',
          '.trip-detail-section-header > div:first-child',
          adjust,
          '.voyage-overview > button',
        ].join(',')}
        onPress={(el) => {
          if (el.matches(adjust)) setEditing(el);
          else if (el.closest('.trip-sheet-grip')) slide(collapsed);
          else choose(el);
        }}
        onSlide={(up, el) => {
          const list = el.closest<HTMLElement>('.trip-agenda-days');
          if (list && list.scrollHeight > list.clientHeight && (up || list.scrollTop > 0)) {
            list.scrollBy({ top: (up ? 1 : -1) * Math.max(80, list.clientHeight - 48) });
          } else if (el.closest('.trip-detail-agenda')) slide(up);
        }}
        nextLabel={collapsed ? '展开总览' : '查看第 ' + day.number + ' 天 →'}
        onNext={() => (collapsed ? slide(true) : go(3))}
        onBack={() => go(1)}
        onSkip={finish}
      />
    );
  }
  if (step === 3 || step === 4) {
    const switching = step === 3;
    return (
      <TourOverlay
        step={step}
        title={switching ? '第 ' + day.number + ' 天的路线' : '调整第 ' + day.number + ' 天的安排'}
        text={
          switching
            ? days.length > 1
              ? '切换日期，地图和日程表会同步更新。点「总览」查看全程。'
              : '地图显示当天路线，下方列出游览时间。点「总览」查看全程。'
            : '点「＋ 景点/活动」加一站。\n点「调整行程」修改顺序和时间。'
        }
        target={switching ? dates : daily}
        secondary={switching ? daily : dates}
        actions={dateButtons + ', ' + daily + ' button'}
        onPress={(el) => {
          if (el.closest(daily)) {
            setStep(4);
            setEditing(el);
          } else choose(el);
        }}
        onNext={() => go(step + 1)}
        onBack={() => go(step - 1)}
        onSkip={finish}
      />
    );
  }
  const useMarker = pins > 0 && !mapUnavailable;
  return (
    <TourOverlay
      step={5}
      title={useMarker ? '景点详情' : '查看当天安排'}
      text={
        useMarker
          ? '数字表示游览顺序。点高亮的数字查看景点介绍和导航。'
          : '地图上暂无景点标记。点底部的日期，展开当天的行程。'
      }
      target={useMarker ? pin : '.trip-sheet-grip'}
      actions={useMarker ? pin : '.trip-sheet-grip'}
      onMissing={useMarker ? setMapUnavailable : undefined}
      onPress={(el) => {
        tour.finishTrip();
        if (useMarker) el.click();
        else show(day.date, false);
      }}
      onBack={() => go(4)}
      nextLabel="完成"
      onNext={finish}
      onSkip={finish}
    />
  );
}
